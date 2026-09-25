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
src/lib/escrow/marketplace-distribution.ts, carries the same warning. The
ledger is authoritative wherever the two differ.

Kept consistent with the ledger so it cannot contradict it:

- The fee is the one counselors formally accept (TAKE_RATE_TERMS in
  src/lib/coach-marketplace.ts): a 17% platform take (by default) PLUS the
  payment processor's actual transaction fee, both deducted from the
  counselor's payout. $100.00 with a $3.20 Stripe fee is $17.00 to the
  platform, $3.20 to Stripe and $79.80 to the counselor.
- The processor fee is never estimated. Release reads Stripe's actual fee from
  the charge's balance transaction and refuses to pay if it is not settled.
- If the fee exceeds the counselor's share, the payout is zero (never
  negative) and the platform bears the excess, as money.ts settleProcessorFee
  does.
- Money is integer minor units and the rate is integer basis points, exactly
  as money.ts splitFee: the platform share is floored and the counselor's
  share is the remainder. No floats.
- Release pays from the take recorded at booking; it never recomputes it.
- The client window is the ledger's CLIENT_WINDOW_HOURS (72), not a second one.
- A full refund before release pays the counselor nothing; Stripe keeps its
  fee on the refunded charge and the platform bears it, as in the ledger.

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


def calculate_booking_split(
    total_amount_cents: int,
    platform_fee_bps: int = DEFAULT_PLATFORM_FEE_BPS,
) -> Dict[str, int]:
    """
    The split fixed at booking, before the processor fee is known.

    Same rule as money.ts splitFee: platform share floored, counselor's share
    (before the processor fee) is the remainder. Integer division only, so no
    float ever touches the amount.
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
        "platform_take_cents": platform_take_cents,
        # NOT what is transferred: the processor fee still comes out of this.
        "coach_share_before_processor_fee_cents": total_amount_cents - platform_take_cents,
    }


def _settle(split: Dict[str, int], processor_fee_cents: int) -> Dict[str, int]:
    """
    money.ts settleProcessorFee at refund 0: the counselor bears the processor
    fee up to their share; any excess is the platform's, so the payout is
    never negative.
    """
    if not _is_int(processor_fee_cents) or processor_fee_cents < 0:
        raise ValueError(
            f"processor_fee_cents must be a non-negative integer, got {processor_fee_cents!r}"
        )
    share = split["coach_share_before_processor_fee_cents"]
    coach_fee = min(processor_fee_cents, share)
    return {
        "gross_amount_cents": split["gross_amount_cents"],
        "platform_fee_bps": split["platform_fee_bps"],
        "platform_take_cents": split["platform_take_cents"],
        "processor_fee_cents": processor_fee_cents,
        "coach_processor_fee_cents": coach_fee,
        "platform_processor_fee_cents": processor_fee_cents - coach_fee,
        "total_coach_deduction_cents": split["platform_take_cents"] + coach_fee,
        "coach_payout_cents": share - coach_fee,
    }


def calculate_marketplace_fees(
    total_amount_cents: int,
    processor_fee_cents: int,
    platform_fee_bps: int = DEFAULT_PLATFORM_FEE_BPS,
) -> Dict[str, int]:
    """
    The split counselors accepted: 17% platform take plus the processor's
    ACTUAL fee, both deducted from the counselor. processor_fee_cents is
    required; there is no default and no estimate.
    """
    return _settle(calculate_booking_split(total_amount_cents, platform_fee_bps), processor_fee_cents)


# Fee types that are the processor's own charge. An application_fee is a
# platform fee this integration never creates; it, and any unknown type, is
# refused rather than deducted from a counselor.
PROCESSOR_FEE_TYPES = ("stripe_fee", "tax", "payment_method_passthrough_fee")


def _get(obj: Any, key: str) -> Any:
    # Stripe objects support both attribute and item access; plain dicts in
    # tests only item access.
    if isinstance(obj, dict):
        return obj.get(key)
    return getattr(obj, key, None)


def fee_from_charge(charge: Any) -> Dict[str, Any]:
    """
    Stripe's actual fee from a charge whose balance_transaction is expanded.
    Mirrors feeFromCharge in src/lib/escrow/stripe-gateway.ts. Raises unless
    the fee is settled and made only of processor fee types.
    """
    if charge is None or isinstance(charge, str):
        raise RuntimeError("Processor fee unknown: the charge is not expanded")
    if _get(charge, "status") != "succeeded" or _get(charge, "paid") is not True:
        raise RuntimeError(f"Processor fee unknown: charge {_get(charge, 'id')} is {_get(charge, 'status')}")
    bt = _get(charge, "balance_transaction")
    if bt is None:
        raise RuntimeError(f"Processor fee unknown: charge {_get(charge, 'id')} has no balance transaction yet")
    if isinstance(bt, str):
        raise RuntimeError(f"Processor fee unknown: balance transaction {bt} was not expanded")
    fee = _get(bt, "fee")
    if not _is_int(fee) or fee < 0:
        raise RuntimeError(f"Processor fee unknown: balance transaction fee is {fee!r}")
    details = _get(bt, "fee_details") or []
    for d in details:
        if _get(d, "type") not in PROCESSOR_FEE_TYPES:
            raise RuntimeError(f"Balance transaction carries a {_get(d, 'type')!r} fee, not a processor fee")
    if details and sum(_get(d, "amount") for d in details) != fee:
        raise RuntimeError("Balance transaction fee does not equal its itemised total")
    return {
        "fee_cents": fee,
        "fee_currency": _get(bt, "currency"),
        "charge_amount_cents": _get(charge, "amount_captured"),
        "charge_currency": _get(charge, "currency"),
        "fee_ref": _get(bt, "id"),
    }


def read_settled_processor_fee(payment_intent_id: str) -> Dict[str, Any]:
    """Stripe's actual fee on a PaymentIntent's charge. Raises if not settled."""
    if stripe is None:
        raise RuntimeError("stripe package is not installed.")
    intent = stripe.PaymentIntent.retrieve(
        payment_intent_id, expand=["latest_charge.balance_transaction"]
    )
    if _get(intent, "status") != "succeeded":
        raise RuntimeError(f"Processor fee unknown: PaymentIntent {payment_intent_id} is {_get(intent, 'status')}")
    return fee_from_charge(_get(intent, "latest_charge"))


def _validate_recorded_split(split: Dict[str, int]) -> None:
    for key in (
        "gross_amount_cents",
        "platform_fee_bps",
        "platform_take_cents",
        "coach_share_before_processor_fee_cents",
    ):
        value = split.get(key)
        if not _is_int(value) or value < 0:
            raise ValueError(f"recorded_split[{key!r}] must be a non-negative integer, got {value!r}")
    # The record is the authority; it is checked for internal consistency, not
    # re-derived from the rate, because re-deriving is the recomputation
    # release must not do.
    if (
        split["platform_take_cents"] + split["coach_share_before_processor_fee_cents"]
        != split["gross_amount_cents"]
    ):
        raise ValueError(
            "platform_take_cents + coach_share_before_processor_fee_cents must equal gross_amount_cents"
        )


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
    payment_intent_id: str,
    currency: str,
    recorded_split: Dict[str, int],
    fee_reader: Any = None,
) -> Dict[str, Any]:
    """
    Step 3: Called when the client window has closed with no complaint.
    Pays the take recorded at booking less Stripe's actual fee, read now from
    the charge's balance transaction. Never recomputes the take, and never
    pays on an unsettled fee.

    fee_reader defaults to read_settled_processor_fee; tests pass their own.
    """
    _validate_recorded_split(recorded_split)
    currency = _normalise_currency(currency)
    reader = fee_reader or read_settled_processor_fee
    fee = reader(payment_intent_id)
    if str(fee["fee_currency"]).lower() != currency or str(fee["charge_currency"]).lower() != currency:
        raise ValueError(
            f"Charge {payment_intent_id} is in {fee['charge_currency']} with its fee in "
            f"{fee['fee_currency']}; this payout is in {currency}"
        )
    if fee["charge_amount_cents"] != recorded_split["gross_amount_cents"]:
        raise ValueError(
            f"Charge {payment_intent_id} captured {fee['charge_amount_cents']}, not the recorded "
            f"{recorded_split['gross_amount_cents']}"
        )
    breakdown = _settle(recorded_split, fee["fee_cents"])
    coach_payout_cents = breakdown["coach_payout_cents"]
    if coach_payout_cents <= 0:
        raise ValueError(f"Coach payout is 0 for session {session_id}; nothing to transfer")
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
                f"(platform fee {recorded_split['platform_fee_bps']} bps plus processor fee)"
            ),
            metadata={
                "session_id": session_id,
                "gross_amount_cents": str(recorded_split["gross_amount_cents"]),
                "platform_fee_bps": str(recorded_split["platform_fee_bps"]),
                "platform_take_cents": str(recorded_split["platform_take_cents"]),
                "processor_fee_cents": str(breakdown["processor_fee_cents"]),
                "coach_processor_fee_cents": str(breakdown["coach_processor_fee_cents"]),
                "processor_fee_ref": str(fee["fee_ref"]),
            },
            idempotency_key=f"marketplace-transfer-{session_id}",
        )
        return {
            "transfer_id": transfer.id,
            "amount_transferred_cents": coach_payout_cents,
            "breakdown": breakdown,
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
    Stripe keeps its fee on the refunded charge; the counselor is paid nothing
    and bears none of it, so it is the platform's cost.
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
def _charge(amount, fee, currency="usd", fee_currency=None, fee_type="stripe_fee", bt_present=True):
    """A charge as Stripe returns it with balance_transaction expanded."""
    fee_currency = fee_currency or currency
    bt = {
        "id": "txn_1",
        "object": "balance_transaction",
        "type": "charge",
        "status": "pending",
        "amount": amount,
        "currency": fee_currency,
        "fee": fee,
        "net": amount - fee,
        "fee_details": [
            {
                "amount": fee,
                "application": None,
                "currency": fee_currency,
                "description": "Stripe processing fees",
                "type": fee_type,
            }
        ],
    }
    return {
        "id": "ch_1",
        "object": "charge",
        "status": "succeeded",
        "paid": True,
        "captured": True,
        "amount": amount,
        "amount_captured": amount,
        "amount_refunded": 0,
        "currency": currency,
        "balance_transaction": bt if bt_present else None,
    }


class TestMarketplaceEscrowLogic(unittest.TestCase):
    def test_fee_split_100_dollars(self):
        """$100.00 with a $3.20 fee: $17.00 platform, $3.20 processor, $79.80 coach."""
        fees = calculate_marketplace_fees(10000, 320)
        self.assertEqual(
            fees,
            {
                "gross_amount_cents": 10000,
                "platform_fee_bps": 1700,
                "platform_take_cents": 1700,
                "processor_fee_cents": 320,
                "coach_processor_fee_cents": 320,
                "platform_processor_fee_cents": 0,
                "total_coach_deduction_cents": 2020,
                "coach_payout_cents": 7980,
            },
        )
        self.assertEqual(
            fees["coach_payout_cents"] + fees["total_coach_deduction_cents"],
            fees["gross_amount_cents"],
        )

    def test_fee_split_50_dollars(self):
        """$50.00 with a $1.75 fee: $8.50 platform, $39.75 coach."""
        fees = calculate_marketplace_fees(5000, 175)
        self.assertEqual(fees["platform_take_cents"], 850)
        self.assertEqual(fees["coach_processor_fee_cents"], 175)
        self.assertEqual(fees["coach_payout_cents"], 3975)

    def test_odd_amounts_conserve_every_cent(self):
        # Same table as the TypeScript suite, so the two cannot drift apart.
        for gross, fee, platform, coach in [
            (1, 0, 0, 1),
            (99, 33, 16, 50),
            (101, 33, 17, 51),
            (333, 40, 56, 237),
            (9999, 320, 1699, 7980),
            (10001, 320, 1700, 7981),
            (12345, 388, 2098, 9859),
            (1234567, 35833, 209876, 988858),
        ]:
            with self.subTest(gross=gross):
                fees = calculate_marketplace_fees(gross, fee)
                self.assertEqual(fees["platform_take_cents"], platform)
                self.assertEqual(fees["coach_payout_cents"], coach)
                self.assertEqual(platform + fees["coach_processor_fee_cents"] + coach, gross)

        for bps in (0, 1, 1500, 1700, 2000, 9999, 10000):
            for fee in (0, 30, 320, 6000):
                for gross in range(0, 5001):
                    f = calculate_marketplace_fees(gross, fee, bps)
                    self.assertEqual(
                        f["platform_take_cents"] + f["coach_processor_fee_cents"] + f["coach_payout_cents"],
                        gross,
                    )
                    self.assertEqual(f["coach_processor_fee_cents"] + f["platform_processor_fee_cents"], fee)
                    self.assertGreaterEqual(f["coach_payout_cents"], 0)

    def test_fee_larger_than_share(self):
        fees = calculate_marketplace_fees(30, 31)
        self.assertEqual(fees["coach_payout_cents"], 0)
        self.assertEqual(fees["coach_processor_fee_cents"], 25)
        self.assertEqual(fees["platform_processor_fee_cents"], 6)

    def test_negotiated_rate(self):
        fees = calculate_marketplace_fees(10000, 320, 1200)
        self.assertEqual(fees["platform_take_cents"], 1200)
        self.assertEqual(fees["coach_payout_cents"], 8480)

    def test_zero_amount(self):
        fees = calculate_marketplace_fees(0, 0)
        self.assertEqual(fees["coach_payout_cents"], 0)
        self.assertEqual(fees["platform_take_cents"], 0)

    def test_invalid_amount(self):
        with self.assertRaises(ValueError):
            calculate_marketplace_fees(-500, 0)
        with self.assertRaises(ValueError):
            calculate_marketplace_fees(100.5, 0)
        with self.assertRaises(ValueError):
            calculate_marketplace_fees(True, 0)
        with self.assertRaises(ValueError):
            calculate_marketplace_fees(100, 3.2)
        with self.assertRaises(ValueError):
            calculate_marketplace_fees(100, -1)

    def test_float_rate_rejected(self):
        with self.assertRaises(ValueError):
            calculate_marketplace_fees(10000, 320, 0.2)
        with self.assertRaises(ValueError):
            calculate_marketplace_fees(10000, 320, 10001)

    def test_booking_split(self):
        self.assertEqual(
            calculate_booking_split(10000),
            {
                "gross_amount_cents": 10000,
                "platform_fee_bps": 1700,
                "platform_take_cents": 1700,
                "coach_share_before_processor_fee_cents": 8300,
            },
        )

    def test_fee_read_from_balance_transaction(self):
        fee = fee_from_charge(_charge(10000, 320))
        self.assertEqual(
            fee,
            {
                "fee_cents": 320,
                "fee_currency": "usd",
                "charge_amount_cents": 10000,
                "charge_currency": "usd",
                "fee_ref": "txn_1",
            },
        )
        with self.assertRaises(RuntimeError):
            fee_from_charge(_charge(10000, 320, bt_present=False))
        with self.assertRaises(RuntimeError):
            fee_from_charge(_charge(10000, 320, fee_type="application_fee"))
        with self.assertRaises(RuntimeError):
            fee_from_charge("ch_unexpanded")

    def test_recorded_split_validation(self):
        good = {
            "gross_amount_cents": 10000,
            "platform_fee_bps": 1200,
            "platform_take_cents": 1200,
            "coach_share_before_processor_fee_cents": 8800,
        }
        _validate_recorded_split(good)
        with self.assertRaises(ValueError):
            _validate_recorded_split({**good, "coach_share_before_processor_fee_cents": 8801})
        with self.assertRaises(ValueError):
            _validate_recorded_split(
                {**good, "platform_take_cents": 1199.5, "coach_share_before_processor_fee_cents": 8800.5}
            )

    def test_release_refuses_bad_split_before_stripe(self):
        # Validation runs before the fee is read and before the
        # stripe-installed check, so this calls nothing.
        def reader(_):
            raise AssertionError("fee must not be read for an invalid split")

        with self.assertRaises(ValueError):
            release_escrow_to_coach(
                "acct_1",
                "s-1",
                "pi_1",
                "usd",
                {
                    "gross_amount_cents": 10000,
                    "platform_fee_bps": 1700,
                    "platform_take_cents": 1700,
                    "coach_share_before_processor_fee_cents": 8400,
                },
                fee_reader=reader,
            )

    def test_release_refuses_unsettled_or_mismatched_fee(self):
        split = calculate_booking_split(10000)

        def unsettled(_):
            return fee_from_charge(_charge(10000, 320, bt_present=False))

        with self.assertRaises(RuntimeError):
            release_escrow_to_coach("acct_1", "s-2", "pi_1", "usd", split, fee_reader=unsettled)
        with self.assertRaises(ValueError):
            release_escrow_to_coach(
                "acct_1", "s-2", "pi_1", "eur", split,
                fee_reader=lambda _: fee_from_charge(_charge(10000, 320, currency="eur", fee_currency="usd")),
            )
        with self.assertRaises(ValueError):
            release_escrow_to_coach(
                "acct_1", "s-2", "pi_1", "usd", split,
                fee_reader=lambda _: fee_from_charge(_charge(9000, 320)),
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
