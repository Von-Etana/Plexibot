import unittest
from fastapi.testclient import TestClient
from main import app


class ServiceTest(unittest.TestCase):
    def test_health(self):
        self.assertEqual(TestClient(app).get("/health").json(), {"service": "research", "status": "up"})
