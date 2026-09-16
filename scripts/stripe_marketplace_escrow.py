"""
Stripe Connect separate charges and transfers -- Python reference script.

---------------------------------------------------------------------------
NOT WIRED. NOT THE PRODUCTION PATH. Do not run this against real money.
---------------------------------------------------------------------------
The production escrow path is the TypeScript ledger in
src/lib/escrow/ledger.ts (createBooking, releaseEscrow, refundEscrow), which
moves money only through the PaymentGatewayAdapter and changes status only
through transitionEscrow, the state machine and its audit trail. This script
calls Stripe directly and writes nothing to that ledger. Nothing imports or
schedules it (verified 2026-09-16). Its TypeScript twin,
src/lib/escrow/marketplace-distribution.ts, carries the same warning.

Kept consistent with the ledger so it cannot contradict it:

- The fee is the one counselors formally accept (TAKE_RATE_TERMS in
  src/lib/coach-marketplace.ts): a flat platform take-rate, 17% by default,
  INCLUSIVE of merchant processing. The card fee is paid out of the platform's
  share and is never deducted a second time from the counselor. $100.00 is
  $17.00 to the platform and $83.00 to the counselor.
- Money is integer minor units and the rate is integer basis points, exactly
  as money.ts splitFee: the platform share is floored and the counselor takes
  the remainder, so the two always sum to the gross. No floats.
- Release pays the split recorded at booking; it never recomputes the fee.
- The client window is the ledger's CLIENT_WINDOW_HOURS (72), not a second one.

Run the unit tests with:  python -m unittest scripts/stripe_marketplace_escrow.py
"""

import os
import unittest
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, Optional

try:
    import stripe
    stripe.api_key = os.getenv("STRIPE_SECRET_KEY")
except ImportError:
    stripe = None  # Handled gracefully if running unit tests without stripe installed


# Mirrors src/lib/escrow/money.ts DEFAULT_PLATFORM_FEE_BPS. 1700 = 17%.
DEFAULT_PLATFORM_FEE_BPS = 1700
BPS_DENOMINATOR = 10_000

# Mirrors src/lib/escrow/ledger.ts CLIENT_WINDOW_HOURS. One window, not two.
COOLDOWN_WINDOW_HOURS = 72

# "Medical Services and Health Practitioners, Not Elsewhere Classified" --
# right for a licensed clinical therapist, wrong for a pastoral coach.
CLINICAL_THERAPIST_MCC = "8099"


def _is_int(value: Any) -> bool:
    # bool is a subclass of int in Python; True must not pass as 1 cent.
    return isinstance(value, int) and not isinstance(value, bool)


def calculate_marketplace_fees(
    total_amount_cents: int,
    platform_fee_bps: int = DEFAULT_PLATFORM_FEE_BPS,
) -> Dict[str, int]:
    """
    The split counselors accepted: a flat take-rate, merchant fees included.

    Same rule as money.ts splitFee: platform share floored, counselor takes
    the remainder. Integer division only, so no float ever touches the amount.
    """
    if not _is_int(total_amount_cents) or total_amount_cents < 0:
        raise ValueError(
            f"total_amount_cents must be a non-negative integer, got {total_amount_cents!r}"
        )
    if not _is_int(platform_fee_bps) or not 0 <= platform_fee_bps <= BPS_DENOMINATOR:
        # A float such as 0.17 is refused rather than read as a rate.
        raise ValueError(
            f"platform_fee_bps must be an integer between 0 and {BPS_DENOMINATOR}, "
            f"got {platform_fee_bps!r}"
        )

    platform_take_cents = (total_amount_cents * platform_fee_bps) // BPS_DENOMINATOR
    return {
        "gross_amount_cents": total_amount_cents,
        "platform_fee_bps": platform_fee_bps,
        # The platform's whole share; Stripe's fee is paid out of it.
        "platform_take_cents": platform_take_cents,
        # Everything withheld from the counselor. Equal to the platform share
        # by the accepted term -- there is no separate card-fee line.
        "total_platform_deduction_cents": platform_take_cents,
        "coach_payout_cents": total_amount_cents - platform_take_cents,
    }


def _validate_recorded_split(split: Dict[str, int]) -> None:
    for key in (
        "gross_amount_cents",
        "platform_fee_bps",
        "platform_take_cents",
        "coach_payout_cents",
    ):
        value = split.get(key)
        if not _is_int(value) or value < 0:
            raise ValueError(f"recorded_split[{key!r}] must be a non-negative integer, got {value!r}")
    # The record is the authority; it is checked for internal consistency, not
    # re-derived from the rate, because re-deriving is the recomputation
    # release must not do.
    if split["platform_take_cents"] + split["coach_payout_cents"] != split["gross_amount_cents"]:
        raise ValueError("platform_take_cents + coach_payout_cents must equal gross_amount_cents")


def _normalise_currency(currency: str) -> str:
    # Required, never defaulted: the platform also settles in NGN, KES and
    # other currencies, and a silent "usd" would mis-denominate those.
    if not isinstance(currency, str) or len(currency) != 3 or not currency.isascii() or not currency.isalpha():
        raise ValueError(f"currency must be a three-letter ISO 4217 code, got {currency!r}")
    return currency.lower()


def merchant_category_for(provider_type: str, explicit_mcc: Optional[str] = None) -> Optional[str]:
    """
    MCC by provider type. A pastoral coach is not a health practitioner, and
    no code is clearly right for an individual faith-based coach, so none is
    guessed: the caller may pass one it can justify, otherwise Stripe-hosted
    onboarding sets the MCC from the industry the coach declares.
    """
    if explicit_mcc is not None and not (len(explicit_mcc) == 4 and explicit_mcc.isdigit()):
        raise ValueError(f"mcc must be four digits, got {explicit_mcc!r}")
    if provider_type == "CLINICAL_THERAPIST":
        if explicit_mcc not in (None, CLINICAL_THERAPIST_MCC):
            raise ValueError(f"A clinical therapist is declared as MCC {CLINICAL_THERAPIST_MCC}")
        return CLINICAL_THERAPIST_MCC
    if provider_type == "PASTORAL_COACH":
        if explicit_mcc == CLINICAL_THERAPIST_MCC:
            raise ValueError("A pastoral coach is not a health practitioner; MCC 8099 would misdeclare them")
        return explicit_mcc
    raise ValueError(f"Provider type {provider_type!r} cannot be onboarded as a payee")


def calculate_cooldown_expiration(delivered_at: Optional[datetime] = None) -> datetime:
    """When the client window closes after delivery."""
    base_time = delivered_at or datetime.now(timezone.utc)
    return base_time + timedelta(hours=COOLDOWN_WINDOW_HOURS)


def create_and_onboard_coach(
    coach_email: str,
    provider_type: str,
    return_url: str,
    refresh_url: str,
    country_code: str = "US",
    mcc: Optional[str] = None,
) -> Dict[str, str]:
    """Step 1: Creates Express Connected Account and generates KYC onboarding link."""
    # Resolved before any Stripe call, so a bad provider type creates nothing.
    resolved_mcc = merchant_category_for(provider_type, mcc)
    if stripe is None:
        raise RuntimeError("stripe package is not installed.")

    business_profile: Dict[str, str] = {
        "product_description": (
            "Licensed marriage and family therapy services"
            if provider_type == "CLINICAL_THERAPIST"
            else "Christian marriage and family coaching (non-clinical)"
        ),
    }
    if resolved_mcc is not None:
        business_profile["mcc"] = resolved_mcc

    try:
        account = stripe.Account.create(
            type="express",
            country=country_code,
            email=coach_email,
            capabilities={
                "card_payments": {"requested": True},
                "transfers": {"requested": True},
            },
            business_profile=business_profile,
        )

        account_link = stripe.AccountLink.create(
            account=account.id,
            refresh_url=refresh_url,
            return_url=return_url,
            type="account_onboarding",
        )

        return {
            "account_id": account.id,
            "onboarding_url": account_link.url,
        }

    except stripe.error.StripeError as e:
        raise RuntimeError(f"Stripe Account Onboarding Failed: {str(e)}") from e


def charge_client_to_escrow(
    customer_id: str,
    payment_method_id: str,
    total_amount_cents: int,
    currency: str,
    session_id: str,
) -> Dict[str, Any]:
    """
    Step 2: Charges customer into Platform escrow balance.
    Linked by transfer_group = session_{session_id}.

    A card needing 3-D Secure returns outcome "requires_action" with the
    client secret for Stripe.js handleNextAction; it is not a failure, and it
    is not paid until the PaymentIntent later reads "succeeded".
    """
    if not _is_int(total_amount_cents) or total_amount_cents <= 0:
        raise ValueError(f"total_amount_cents must be a positive integer, got {total_amount_cents!r}")
    currency = _normalise_currency(currency)
    if stripe is None:
        raise RuntimeError("stripe package is not installed.")

    transfer_group = f"session_{session_id}"
    try:
        intent = stripe.PaymentIntent.create(
            amount=total_amount_cents,
            currency=currency,
            customer=customer_id,
            payment_method=payment_method_id,
            confirm=True,
            use_stripe_sdk=True,
            automatic_payment_methods={"enabled": True, "allow_redirects": "never"},
            transfer_group=transfer_group,
            description=f"Marketplace Counseling Escrow - Session {session_id}",
            metadata={
                "session_id": session_id,
                "type": "counseling_escrow",
            },
            idempotency_key=f"marketplace-charge-{session_id}",
        )
    except stripe.error.CardError as e:
        raise RuntimeError(f"Card declined: {e.user_message}") from e
    except stripe.error.StripeError as e:
        raise RuntimeError(f"Payment processing error: {str(e)}") from e

    if intent.status in ("succeeded", "processing"):
        return {
            "outcome": intent.status,
            "payment_intent_id": intent.id,
            "transfer_group": transfer_group,
        }
    if intent.status == "requires_action":
        next_action = getattr(intent, "next_action", None)
        return {
            "outcome": "requires_action",
            "payment_intent_id": intent.id,
            "transfer_group": transfer_group,
            "client_secret": intent.client_secret,
            "next_action_type": getattr(next_action, "type", None) or "unknown",
        }
    raise RuntimeError(f"Payment not completed: PaymentIntent {intent.id} is {intent.status}")


def release_escrow_to_coach(
    coach_stripe_id: str,
    session_id: str,
    currency: str,
    recorded_split: Dict[str, int],
) -> Dict[str, Any]:
    """
    Step 3: Called when the client window has closed with no complaint.
    Pays recorded_split["coach_payout_cents"], fixed at booking. Never
    recomputes the fee, so a later rate change cannot alter what is owed.
    """
    _validate_recorded_split(recorded_split)
    currency = _normalise_currency(currency)
    coach_payout_cents = recorded_split["coach_payout_cents"]
    if coach_payout_cents <= 0:
        raise ValueError(f"Recorded coach payout is 0 for session {session_id}")
    if stripe is None:
        raise RuntimeError("stripe package is not installed.")

    try:
        transfer = stripe.Transfer.create(
            amount=coach_payout_cents,
            currency=currency,
            destination=coach_stripe_id,
            transfer_group=f"session_{session_id}",
            description=(
                f"Payout for Session {session_id} "
                f"(platform fee {recorded_split['platform_fee_bps']} bps, merchant fees included)"
            ),
            metadata={
                "session_id": session_id,
                "gross_amount_cents": str(recorded_split["gross_amount_cents"]),
                "platform_fee_bps": str(recorded_split["platform_fee_bps"]),
                "platform_take_cents": str(recorded_split["platform_take_cents"]),
            },
            idempotency_key=f"marketplace-transfer-{session_id}",
        )
        return {
            "transfer_id": transfer.id,
            "amount_transferred_cents": coach_payout_cents,
        }
    except stripe.error.StripeError as e:
        raise RuntimeError(f"Transfer to coach failed: {str(e)}") from e


def refund_complained_session(
    payment_intent_id: str,
    session_id: str,
    reason: str = "requested_by_customer",
) -> Dict[str, Any]:
    """
    Step 4: If a complaint is filed during the client window, refund the
    customer in full from the platform balance. Safe only before release.
    """
    if stripe is None:
        raise RuntimeError("stripe package is not installed.")

    try:
        refund = stripe.Refund.create(
            payment_intent=payment_intent_id,
            reason="fraudulent" if reason == "fraud" else "requested_by_customer",
            metadata={
                "session_id": session_id,
                "action": "cooldown_complaint_refund",
            },
            idempotency_key=f"marketplace-refund-{session_id}",
        )
        return {
            "refund_id": refund.id,
            "status": refund.status,
        }
    except stripe.error.StripeError as e:
        raise RuntimeError(f"Refund failed: {str(e)}") from e


# =====================================================================
# Unit Tests
# =====================================================================
class TestMarketplaceEscrowLogic(unittest.TestCase):
    def test_fee_split_100_dollars(self):
        """$100.00 session: $17.00 to the platform (card fee inside it), $83.00 to the coach."""
        fees = calculate_marketplace_fees(10000)
        self.assertEqual(
            fees,
            {
                "gross_amount_cents": 10000,
                "platform_fee_bps": 1700,
                "platform_take_cents": 1700,
                "total_platform_deduction_cents": 1700,
                "coach_payout_cents": 8300,
            },
        )
        self.assertEqual(
            fees["coach_payout_cents"] + fees["total_platform_deduction_cents"],
            fees["gross_amount_cents"],
        )

    def test_fee_split_50_dollars(self):
        """$50.00 session: $8.50 platform, $41.50 coach."""
        fees = calculate_marketplace_fees(5000)
        self.assertEqual(fees["platform_take_cents"], 850)
        self.assertEqual(fees["total_platform_deduction_cents"], 850)
        self.assertEqual(fees["coach_payout_cents"], 4150)

    def test_odd_amounts_conserve_every_cent(self):
        # Same table as the TypeScript suite, so the two cannot drift apart.
        for gross, platform, coach in [
            (1, 0, 1),
            (99, 16, 83),
            (101, 17, 84),
            (333, 56, 277),
            (9999, 1699, 8300),
            (10001, 1700, 8301),
            (12345, 2098, 10247),
            (1234567, 209876, 1024691),
        ]:
            with self.subTest(gross=gross):
                fees = calculate_marketplace_fees(gross)
                self.assertEqual(fees["platform_take_cents"], platform)
                self.assertEqual(fees["coach_payout_cents"], coach)

        for bps in (0, 1, 1500, 1700, 2000, 9999, 10000):
            for gross in range(0, 5001):
                fees = calculate_marketplace_fees(gross, bps)
                self.assertEqual(fees["platform_take_cents"] + fees["coach_payout_cents"], gross)

    def test_negotiated_rate(self):
        fees = calculate_marketplace_fees(10000, 1200)
        self.assertEqual(fees["platform_take_cents"], 1200)
        self.assertEqual(fees["coach_payout_cents"], 8800)

    def test_zero_amount(self):
        fees = calculate_marketplace_fees(0)
        self.assertEqual(fees["coach_payout_cents"], 0)
        self.assertEqual(fees["platform_take_cents"], 0)

    def test_invalid_amount(self):
        with self.assertRaises(ValueError):
            calculate_marketplace_fees(-500)
        with self.assertRaises(ValueError):
            calculate_marketplace_fees(100.5)
        with self.assertRaises(ValueError):
            calculate_marketplace_fees(True)

    def test_float_rate_rejected(self):
        with self.assertRaises(ValueError):
            calculate_marketplace_fees(10000, 0.2)
        with self.assertRaises(ValueError):
            calculate_marketplace_fees(10000, 10001)

    def test_recorded_split_validation(self):
        good = {
            "gross_amount_cents": 10000,
            "platform_fee_bps": 1200,
            "platform_take_cents": 1200,
            "coach_payout_cents": 8800,
        }
        _validate_recorded_split(good)
        with self.assertRaises(ValueError):
            _validate_recorded_split({**good, "coach_payout_cents": 8801})
        with self.assertRaises(ValueError):
            _validate_recorded_split({**good, "platform_take_cents": 1199.5, "coach_payout_cents": 8800.5})

    def test_release_refuses_bad_split_before_stripe(self):
        # Validation runs before the stripe-installed check, so this holds
        # with or without the stripe package present, and calls nothing.
        with self.assertRaises(ValueError):
            release_escrow_to_coach(
                "acct_1",
                "s-1",
                "usd",
                {
                    "gross_amount_cents": 10000,
                    "platform_fee_bps": 1700,
                    "platform_take_cents": 1700,
                    "coach_payout_cents": 8400,
                },
            )

    def test_currency(self):
        self.assertEqual(_normalise_currency("NGN"), "ngn")
        with self.assertRaises(ValueError):
            _normalise_currency("dollars")

    def test_mcc_by_provider_type(self):
        self.assertEqual(merchant_category_for("CLINICAL_THERAPIST"), "8099")
        self.assertIsNone(merchant_category_for("PASTORAL_COACH"))
        self.assertEqual(merchant_category_for("PASTORAL_COACH", "7299"), "7299")
        with self.assertRaises(ValueError):
            merchant_category_for("PASTORAL_COACH", "8099")
        with self.assertRaises(ValueError):
            merchant_category_for("AI_COMPANION")

    def test_cooldown_window(self):
        base_time = datetime(2026, 9, 1, 10, 0, 0, tzinfo=timezone.utc)
        expires_at = calculate_cooldown_expiration(base_time)
        self.assertEqual(expires_at, datetime(2026, 9, 4, 10, 0, 0, tzinfo=timezone.utc))
        self.assertEqual(expires_at - base_time, timedelta(hours=72))


if __name__ == "__main__":
    unittest.main()
