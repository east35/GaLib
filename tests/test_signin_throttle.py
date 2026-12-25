import unittest
from unittest import mock

import app as galib
import throttle


class SignInThrottleTests(unittest.TestCase):
    def setUp(self):
        self.now = 1000.0
        for name, value in {
            "AUTH_ENABLED": True, "AUTH_PASSWORD": "right", "AUTH_USERNAME": "",
            "CLIENT_IP_HEADER": "CF-Connecting-IP",
            "signin_throttle": throttle.Throttle(clock=lambda: self.now),
        }.items():
            patch = mock.patch.object(galib, name, value)
            patch.start()
            self.addCleanup(patch.stop)

    def sign_in(self, password, ip="203.0.113.1"):
        # A fresh client each time: a guesser doesn't keep cookies.
        return galib.app.test_client().post(
            "/login", data={"password": password}, headers={"CF-Connecting-IP": ip})

    def lock(self, **kw):
        for _ in range(5):
            self.assertEqual(self.sign_in("wrong", **kw).status_code, 200)

    def test_even_the_right_password_waits_after_five_wrong_ones(self):
        self.lock()
        refused = self.sign_in("right")
        self.assertEqual(refused.status_code, 429)
        self.assertIn(b"Too many wrong passwords", refused.data)
        self.assertGreater(int(refused.headers["Retry-After"]), 0)
        self.now += 6
        self.assertEqual(self.sign_in("right").status_code, 302)

    def test_a_guesser_elsewhere_does_not_lock_the_owner_out(self):
        self.lock()
        self.assertEqual(self.sign_in("right", ip="198.51.100.7").status_code, 302)

    def test_signing_in_clears_the_count(self):
        for _ in range(4):
            self.sign_in("wrong")
        self.assertEqual(self.sign_in("right").status_code, 302)
        self.lock()

    def test_header_is_ignored_unless_configured(self):
        with mock.patch.object(galib, "CLIENT_IP_HEADER", ""):
            for n in range(5):
                self.sign_in("wrong", ip=f"203.0.113.{n}")
            self.assertEqual(self.sign_in("right", ip="198.51.100.9").status_code, 429)

    def test_a_malformed_address_shares_the_proxy_wait(self):
        for n in range(5):
            self.sign_in("wrong", ip=f"junk{n}")
        self.assertEqual(self.sign_in("right", ip="junk9").status_code, 429)


if __name__ == "__main__":
    unittest.main()
