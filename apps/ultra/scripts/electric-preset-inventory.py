"""Use the same bounded XML reader and rack traversal for Electric as Analog."""
from pathlib import Path
import re
import runpy
import sys


if __name__ == '__main__':
    common = runpy.run_path(str(Path(__file__).with_name('analog-preset-inventory.py')))
    common['inventory'](zip(sys.argv[1::2], sys.argv[2::2], strict=True),
                        'electric', 'LoungeLizard', re.compile(rb'<LoungeLizard(?:[\s/>])'))
