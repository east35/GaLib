import io
import tempfile
import unittest
import zipfile
from pathlib import Path
from unittest.mock import patch

from PIL import Image

import app as galib


class VolumeCoverTests(unittest.TestCase):
    def test_current_volume_and_legacy_cover_are_cached_separately(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            series = root / "Books"
            series.mkdir()
            for volume, chapter, color in [(1, 1, "red"), (2, 10, "blue"), (2, 2, "green")]:
                with zipfile.ZipFile(series / f"Vol {volume} Chapter {chapter}.cbz", "w") as archive:
                    for name, paint in [("001.png", "white"), ("002.png", color)]:
                        buf = io.BytesIO()
                        Image.new("RGB", (40, 60), paint).save(buf, "PNG")
                        archive.writestr(name, buf.getvalue())
                    archive.writestr("ComicInfo.xml", '<ComicInfo><Pages><Page Image="1" Type="FrontCover"/></Pages></ComicInfo>')
            Image.new("RGB", (40, 60), "black").save(series / "thumb.jpg")
            with patch.object(galib, "current_folder", return_value=str(root)), patch.object(
                galib, "CONFIG_PATH", root / "config/settings.json"
            ), patch.object(galib, "AUTH_ENABLED", False):
                client = galib.app.test_client()
                def pixel(chapter=None):
                    response = client.get("/api/series/Books/cover", query_string={"chapter": chapter} if chapter else {})
                    try:
                        self.assertEqual(response.status_code, 200)
                        with Image.open(io.BytesIO(response.data)) as img:
                            return img.getpixel((0, 0))
                    finally:
                        response.close()
                self.assertGreater(pixel("Vol 1 Chapter 1.cbz")[0], 245)
                self.assertGreater(pixel("Vol 2 Chapter 10.cbz")[1], 120)
                self.assertEqual(pixel("Vol 2 Chapter 2.cbz"), pixel("Vol 2 Chapter 10.cbz"))
                self.assertEqual(pixel("missing.cbz"), pixel())
                self.assertEqual(len(list((root / "config/cover-cache").glob("*.jpg"))), 2)
