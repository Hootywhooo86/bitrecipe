"""Writes assets.blood: the sample recipes and the pixel font, packed into the program.
Run after changing app/js/samples.js or the font (needs node, fonttools and brotli)."""
import base64, io, json, pathlib, subprocess
from fontTools.ttLib import TTFont

here = pathlib.Path(__file__).parent
js = f"import('{(here / '../app/js/samples.js').resolve().as_uri()}').then(m => console.log(JSON.stringify(m.SAMPLES)))"
recipes = json.loads(subprocess.run(["node", "--input-type=module", "-e", js], check=True, capture_output=True, text=True).stdout)
font = TTFont(here / "../app/fonts/Jersey10.woff2")
font.flavor = None
buf = io.BytesIO()
font.save(buf)
text = json.dumps({"recipes": recipes}, ensure_ascii=False).replace("\\", "\\\\").replace('"', '\\"').replace("$", "\\$")
(here / "assets.blood").write_text(
    "// Made by make-assets.py. Don't edit by hand.\nnamespace recipix.assets\n\n"
    f'pub const SAMPLES: str = "{text}"\n\n'
    "/// Jersey 10 (SIL Open Font License, see app/fonts/Jersey10-OFL.txt).\n"
    f'pub const FONT: str = "{base64.b64encode(buf.getvalue()).decode()}"\n', encoding="utf-8")
