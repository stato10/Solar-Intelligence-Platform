import io
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

from scripts.forecast_shadow.pvdaq_sample import BASE, OBJECTS, NoRedirects, fetch


class PublicDownloadTests(unittest.TestCase):
    def test_gets_only_fixed_public_objects_without_private_headers_or_body(self):
        requests = []

        def response(request, timeout):
            requests.append(request)
            body = io.BytesIO(b"public fixture")
            body.headers = {}
            return body

        opener = Mock()
        opener.open.side_effect = response
        with tempfile.TemporaryDirectory() as directory, patch("urllib.request.build_opener", return_value=opener):
            result = fetch(Path(directory))
            manifest = json.loads((Path(directory)/"source-manifest.json").read_text())
        self.assertEqual(result["downloadedObjects"], len(OBJECTS))
        self.assertEqual([r.full_url for r in requests], [BASE+key for key in OBJECTS.values()])
        for request in requests:
            self.assertEqual(request.get_method(), "GET")
            self.assertIsNone(request.data)
            self.assertEqual(dict(request.header_items()), {"User-agent": "PublicDatasetReader/1.0"})
        self.assertTrue(all(len(record["sha256"]) == 64 for record in manifest["files"]))

    def test_redirects_are_rejected(self):
        with self.assertRaises(ValueError):
            NoRedirects().redirect_request(None, None, 302, "", {}, "https://example.com/upload")


if __name__ == "__main__":
    unittest.main()
