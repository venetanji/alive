import gzip
import json
from pathlib import Path
import re
import sys
import xml.etree.ElementTree as ET


RACK_LIMIT = 16 * 1024 * 1024
DEVICE_LIMIT = 1024 * 1024
ANALOG = re.compile(rb'<UltraAnalog(?:[\s/>])')
DECLARATION = re.compile(rb'<!DOCTYPE|<!ENTITY', re.I)


def emit(record):
    print(json.dumps(record, separators=(',', ':')))


def tree(element):
    return [element.tag, element.attrib, [tree(child) for child in element]]


def read_xml(path):
    with path.open('rb') as stream:
        header = stream.read(2)
        stream.seek(0)
        if header == b'\x1f\x8b':
            with gzip.GzipFile(fileobj=stream) as compressed:
                return compressed.read(RACK_LIMIT + 1)
        return stream.read(RACK_LIMIT + 1)


def inventory(roots):
    seen_roots, seen_files = set(), set()
    for source, supplied_root in roots:
        root = Path(supplied_root).resolve()
        if root in seen_roots:
            continue
        seen_roots.add(root)
        report = dict(root=str(root), source=source, present=root.is_dir(), adv=0,
                      adg=0, alp=0, analogDevices=0, analogRacks=0, readErrors=0)
        if not report['present']:
            emit({'inventory': report})
            continue
        for path in sorted(root.rglob('*')):
            suffix = path.suffix.lower().removeprefix('.')
            if suffix not in ('adv', 'adg', 'alp') or not path.is_file():
                continue
            real_path = path.resolve()
            if real_path in seen_files or not real_path.is_relative_to(root):
                continue
            seen_files.add(real_path)
            report[suffix] += 1
            if suffix == 'alp':
                continue
            try:
                data = read_xml(real_path)
                if len(data) > RACK_LIMIT:
                    raise ValueError('preset XML exceeds 16 MiB')
                xml = data
                if data.startswith((b'\xff\xfe', b'\xfe\xff')):
                    xml = data.decode('utf-16')
                    data = xml.encode('utf-8')
                if not ANALOG.search(data):
                    continue
                if DECLARATION.search(data):
                    raise ValueError('DTD and entity declarations are unsupported')
                document = ET.fromstring(xml)
                if not list(document.iter('UltraAnalog')):
                    continue
                if suffix == 'adg':
                    report['analogRacks'] += 1
                    continue
                report['analogDevices'] += 1
                if len(data) > DEVICE_LIMIT or sum(1 for _ in document.iter()) > 8192:
                    raise ValueError('Analog preset exceeds the XML size or element limit')
                emit({'path': str(real_path), 'name': path.stem,
                      'category': path.parent.name if path.parent != root else source,
                      'tree': tree(document)})
            except (OSError, EOFError, ValueError, ET.ParseError, RecursionError) as error:
                report['readErrors'] += 1
                emit({'path': str(real_path), 'reason': str(error)})
        emit({'inventory': report})


if __name__ == '__main__':
    inventory(zip(sys.argv[1::2], sys.argv[2::2], strict=True))
