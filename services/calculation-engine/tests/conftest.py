import pytest

from app.middleware import RateLimiter


@pytest.fixture(autouse=True)
def _reset_rate_limiters_between_tests():
    RateLimiter.reset_all()
    yield
    RateLimiter.reset_all()
