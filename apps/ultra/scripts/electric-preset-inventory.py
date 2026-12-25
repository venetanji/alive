"""Discover standalone Electric presets using the installed preset XML format."""

import hashlib
from pathlib import Path
import re
import runpy
import sys
import xml.etree.ElementTree as ET


# Reuse the installed-preset decoding limits and tree projection.
common = runpy.run_path(str(Path(__file__).with_name("analog-preset-inventory.py")))
read_xml, emit, tree = (common[name] for name in ("read_xml", "emit", "tree"))
RACK_LIMIT, DEVICE_LIMIT, DECLARATION = (
    common[name] for name in ("RACK_LIMIT", "DEVICE_LIMIT", "DECLARATION")
)
ELECTRIC = re.compile(rb"<LoungeLizard(?:[\s/>])")


def inventory(roots):
    seen_roots, seen_files = set(), set()
    for source, supplied_root in roots:
        root = Path(supplied_root).resolve()
        if root in seen_roots:
            continue
        seen_roots.add(root)
        report = dict(root=str(root), source=source, present=root.is_dir(),
                      adv=0, adg=0, alp=0, electricDevices=0, electricRacks=0, readErrors=0)
        for path in sorted(root.rglob("*")):
            suffix = path.suffix.lower().removeprefix(".")
            if suffix not in ("adv", "adg", "alp") or not path.is_file():
                continue
            real_path = path.resolve()
            if real_path in seen_files or not real_path.is_relative_to(root):
                continue
            seen_files.add(real_path)
            report[suffix] += 1
            if suffix == "alp":
                continue
            try:
                data = read_xml(real_path)
                if len(data) > RACK_LIMIT:
                    raise ValueError("preset XML exceeds 16 MiB")
                xml = data
                if data.startswith((b"\xff\xfe", b"\xfe\xff")):
                    xml = data.decode("utf-16")
                    data = xml.encode("utf-8")
                if not ELECTRIC.search(data):
                    continue
                if DECLARATION.search(data):
                    raise ValueError("DTD and entity declarations are unsupported")
                document = ET.fromstring(xml)
                if next(document.iter("LoungeLizard"), None) is None:
                    continue
                if suffix == "adg":
                    report["electricRacks"] += 1
                    continue
                report["electricDevices"] += 1
                if len(data) > DEVICE_LIMIT or sum(1 for _ in document.iter()) > 8192:
                    raise ValueError("Electric preset exceeds the XML size or element limit")
                emit({"path": str(real_path), "name": path.stem,
                      "category": path.parent.name if path.parent != root else source,
                      "xmlSha256": hashlib.sha256(data).hexdigest(), "tree": tree(document)})
            except (OSError, EOFError, ValueError, ET.ParseError, RecursionError) as error:
                report["readErrors"] += 1
                emit({"path": str(real_path), "reason": str(error)})
        emit({"inventory": report})


if __name__ == "__main__":
    inventory(zip(sys.argv[1::2], sys.argv[2::2], strict=True))
