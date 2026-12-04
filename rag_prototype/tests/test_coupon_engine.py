"""
The coupon scenarios, run against the real discount engine.

What this file is. It was added to rag_prototype/tests by another writer. It
does not test anything in this service -- rag_prototype has no coupons -- and as
first written it did not test anything in MyVow either: it defined its own
validate_and_apply_coupon inside the test file and asserted against that, so
it could only ever fail if it disagreed with itself. Its copy of the rules was
also wrong about the real engine, src/lib/pricing/discounts.ts, in three ways:

  - it had no ownership check, which the real engine applies FIRST as a
    security boundary (a code owned by one counselor or church must not apply
    to another's sale);
  - it had no per-client limit;
  - it rejected a currency mismatch for every code, where the real engine
    treats a PERCENTAGE code as currency-agnostic and checks currency only for
    FIXED_AMOUNT codes.

It is kept, and made to test something real: the original four scenarios, and
the rules the copy was missing, are run through the TypeScript engine itself,
compiled on the fly with the repository's own esbuild and executed by node.
The engine is authoritative; this file never restates its rules, it only
states the verdict each scenario must get.

The engine's own unit tests are __tests__/pricing-discounts.test.ts, which is
where coupon tests belong. These run only where the repository's node_modules
are installed, and are skipped -- saying why -- in a standalone copy of
rag_prototype.
"""
from __future__ import annotations

import json
import shutil
import subprocess
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest

from tests.conftest import REPO_ROOT

ENGINE = REPO_ROOT / "src" / "lib" / "pricing" / "discounts.ts"
ESBUILD = REPO_ROOT / "node_modules" / "esbuild" / "bin" / "esbuild"
NODE = shutil.which("node")

pytestmark = pytest.mark.skipif(
    NODE is None or not ESBUILD.exists() or not ENGINE.exists(),
    reason="needs node and the repository's node_modules to run src/lib/pricing/discounts.ts",
)

NOW = datetime(2026, 9, 19, 12, 0, tzinfo=timezone.utc)
COUNSELOR = "c0000000-0000-4000-8000-000000000001"
OTHER_COUNSELOR = "c0000000-0000-4000-8000-000000000002"
CHURCH = "d0000000-0000-4000-8000-000000000001"


def _iso(value: datetime) -> str:
    return value.isoformat().replace("+00:00", "Z")


def coupon(**overrides):
    """A code the engine approves under context(), like the original setUp."""
    base = {
        "ownerType": "COUNSELOR",
        "ownerCounselorId": COUNSELOR,
        "ownerChurchId": None,
        "discountType": "FIXED_AMOUNT",
        "discountValue": 1500,
        "currency": "USD",
        "maxRedemptions": 500,
        "currentRedemptions": 12,
        "perClientLimit": 1,
        "validFrom": _iso(NOW - timedelta(days=1)),
        "validUntil": _iso(NOW + timedelta(days=5)),
        "isActive": True,
    }
    base.update(overrides)
    return base


def context(**overrides):
    base = {
        "counselorId": COUNSELOR,
        "subjectChurchIds": [],
        "currency": "USD",
        "grossCents": 10000,
        "subjectRedemptions": 0,
        "now": _iso(NOW),
    }
    base.update(overrides)
    return base


_RUNNER = r"""
// With -e there is no script path, so the first argument is argv[1].
const engine = require(process.argv[1]);
const cases = JSON.parse(require('fs').readFileSync(0, 'utf8'));
const out = cases.map(([candidate, context]) => engine.validateDiscountCode(
  { ...candidate, validFrom: new Date(candidate.validFrom), validUntil: new Date(candidate.validUntil) },
  { ...context, now: new Date(context.now) },
));
process.stdout.write(JSON.stringify(out));
"""


@pytest.fixture(scope="module")
def engine(tmp_path_factory) -> Path:
    out = tmp_path_factory.mktemp("discounts") / "discounts.cjs"
    subprocess.run(
        [NODE, str(ESBUILD), str(ENGINE), "--bundle", "--format=cjs", "--platform=node", f"--outfile={out}"],
        check=True,
        capture_output=True,
        cwd=REPO_ROOT,
    )
    return out


def run(engine: Path, *cases):
    result = subprocess.run(
        [NODE, "-e", _RUNNER, str(engine)],
        input=json.dumps(cases).encode("utf-8"),
        check=True,
        capture_output=True,
        cwd=REPO_ROOT,
    )
    return json.loads(result.stdout)


def verdict(engine: Path, candidate, ctx=None):
    return run(engine, (candidate, ctx or context()))[0]


# --- The original four scenarios -------------------------------------------


def test_active_valid_coupon(engine):
    assert verdict(engine, coupon()) == {"status": "APPROVED", "discountCents": 1500}


def test_expired_coupon(engine):
    expired = coupon(validUntil=_iso(NOW - timedelta(hours=1)))
    assert verdict(engine, expired) == {"status": "REJECTED", "reason": "COUPON_EXPIRED"}


def test_over_redemption_limits(engine):
    capped = coupon(currentRedemptions=500, maxRedemptions=500)
    assert verdict(engine, capped) == {"status": "REJECTED", "reason": "MAX_REDEMPTIONS_REACHED"}


def test_currency_cross_border_boundaries(engine):
    # A fixed-amount code in dollars cannot be spent at checkout in naira.
    assert verdict(engine, coupon(), context(currency="NGN")) == {"status": "REJECTED", "reason": "CURRENCY_MISMATCH"}


# --- What the in-file copy had wrong ---------------------------------------


def test_a_percentage_code_is_currency_agnostic(engine):
    percent = coupon(discountType="PERCENTAGE", discountValue=1000, currency=None)
    assert verdict(engine, percent, context(currency="NGN")) == {"status": "APPROVED", "discountCents": 1000}


def test_another_counselors_code_is_refused_before_anything_else(engine):
    # Inactive AND expired AND someone else's: ownership is reported, so a
    # caller learns nothing about a code that is not theirs.
    foreign = coupon(ownerCounselorId=OTHER_COUNSELOR, isActive=False, validUntil=_iso(NOW - timedelta(days=1)))
    assert verdict(engine, foreign) == {"status": "REJECTED", "reason": "OWNER_MISMATCH"}


def test_a_church_code_applies_only_inside_its_congregation(engine):
    church = coupon(ownerType="CHURCH", ownerCounselorId=None, ownerChurchId=CHURCH)
    assert verdict(engine, church)["reason"] == "OWNER_MISMATCH"
    assert verdict(engine, church, context(subjectChurchIds=[CHURCH]))["status"] == "APPROVED"


def test_the_per_client_limit_is_enforced(engine):
    assert verdict(engine, coupon(), context(subjectRedemptions=1)) == {
        "status": "REJECTED",
        "reason": "PER_CLIENT_LIMIT_REACHED",
    }


def test_the_discount_never_exceeds_the_price(engine):
    generous = coupon(discountValue=50000)
    assert verdict(engine, generous) == {"status": "APPROVED", "discountCents": 10000}
