import gzip
import hashlib
import json
from pathlib import Path
import re
import sys
import zlib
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


def rack_layers(document, tag, path, digest):
    """Extract individual instrument states only. Never flatten a rack into one sound."""
    if document.tag != 'Ableton' or len(document) != 1 or document[0].tag != 'GroupDevicePreset':
        return
    models = document[0].findall(f'.//DevicePresets/AbletonDevicePreset/Device/{tag}')
    for index, model in enumerate(models, 1):
        name = path.stem if len(models) == 1 else f'{path.stem} · {index}'
        record = dict(path=str(path), name=name, category='Rack layers',
                      layer=index, xmlSha256=digest)
        if (sum(1 for _ in model.iter()) >= 8192
                or len(ET.tostring(model, encoding='utf-8')) > DEVICE_LIMIT):
            yield dict(record, reason='Rack layer exceeds the device size or element limit')
        elif model.find('On/Manual') is None or model.find('On/Manual').get('Value') != 'true':
            yield dict(record, reason='Inactive or missing instrument switch in rack layer')
        else:
            yield dict(record, tree=['Ableton', document.attrib, [tree(model)]])


def inventory(roots, instrument='analog', tag='UltraAnalog', pattern=ANALOG):
    seen_roots, seen_files = set(), set()
    for source, supplied_root in roots:
        root = Path(supplied_root).resolve()
        if root in seen_roots:
            continue
        seen_roots.add(root)
        report = dict(root=str(root), source=source, present=root.is_dir(), adv=0,
                      adg=0, alp=0, readErrors=0, rackLayers=0)
        report[instrument + "Devices"] = report[instrument + "Racks"] = 0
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
                if not pattern.search(data):
                    continue
                if DECLARATION.search(data):
                    raise ValueError('DTD and entity declarations are unsupported')
                document = ET.fromstring(xml)
                if next(document.iter(tag), None) is None:
                    continue
                if suffix == 'adg':
                    report[instrument + 'Racks'] += 1
                    for record in rack_layers(document, tag, real_path, hashlib.sha256(data).hexdigest()):
                        report['rackLayers'] += 1
                        emit(record)
                    continue
                report[instrument + 'Devices'] += 1
                if len(data) > DEVICE_LIMIT or sum(1 for _ in document.iter()) > 8192:
                    raise ValueError(f'{instrument.title()} preset exceeds the XML size or element limit')
                emit({'path': str(real_path), 'name': path.stem,
                      'category': path.parent.name if path.parent != root else source,
                      'tree': tree(document), 'xmlSha256': hashlib.sha256(data).hexdigest()})
            except (OSError, EOFError, ValueError, ET.ParseError, RecursionError, zlib.error, LookupError) as error:
                report['readErrors'] += 1
                emit({'path': str(real_path), 'reason': str(error)})
        emit({'inventory': report})


if __name__ == '__main__':
    inventory(zip(sys.argv[1::2], sys.argv[2::2], strict=True))
