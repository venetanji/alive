"""Use the same bounded XML reader and rack traversal as Analog."""
from pathlib import Path
import re
import runpy
import sys


if __name__ == '__main__':
    common = runpy.run_path(str(Path(__file__).with_name('analog-preset-inventory.py')))
    instrument = sys.argv[1]
    tag = {'electric': 'LoungeLizard', 'tension': 'StringStudio'}[instrument]
    common['inventory'](zip(sys.argv[2::2], sys.argv[3::2], strict=True),
                        instrument, tag, re.compile(b'<' + tag.encode() + rb'(?:[\s/>])'))
