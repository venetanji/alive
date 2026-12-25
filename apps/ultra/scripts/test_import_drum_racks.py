import hashlib
import importlib.util
import json
import pathlib
import subprocess
import sys
import tempfile
import unittest
import xml.etree.ElementTree as ET

import numpy as np


SCRIPT = pathlib.Path(__file__).with_name('import-drum-racks.py')
spec = importlib.util.spec_from_file_location('drum_racks', SCRIPT.with_name('import_drum_racks.py'))
drum = importlib.util.module_from_spec(spec)
spec.loader.exec_module(drum)


class DrumRackImportTest(unittest.TestCase):
    def test_receive_note_crop_transpose_gain_and_choke(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = pathlib.Path(tmp)
            (root / 'Samples').mkdir()
            sample = root / 'Samples' / 'kick.wav'
            signal = np.column_stack([np.arange(100, dtype=np.float32) / 200] * 2)
            sample.write_bytes(drum.wave_bytes(signal))
            xml = ET.fromstring('''<Ableton MajorVersion="5"><GroupDevicePreset>
              <Device><DrumGroupDevice/></Device><BranchPresets><DrumBranchPreset>
              <Name Value="Kick"/><ZoneSettings><ReceivingNote Value="92"/>
              <SendingNote Value="60"/><ChokeGroup Value="2"/></ZoneSettings>
              <DevicePresets><AbletonDevicePreset><Device><OriginalSimpler>
              <Pitch><TransposeKey><Manual Value="12"/></TransposeKey></Pitch>
              <VolumeAndPan><Volume><Manual Value="-6.020599913"/></Volume></VolumeAndPan>
              <Globals><PlaybackMode Value="1"/></Globals><Player><MultiSampleMap><SampleParts>
              <MultiSamplePart><SampleStart Value="20"/><SampleEnd Value="59"/>
              <SampleRef><DefaultDuration Value="100"/><DefaultSampleRate Value="48000"/>
              <FileRef><RelativePath Value="Samples/kick.wav"/></FileRef></SampleRef>
              </MultiSamplePart></SampleParts></MultiSampleMap></Player>
              </OriginalSimpler><Eq8/></Device></AbletonDevicePreset></DevicePresets>
              </DrumBranchPreset></BranchPresets></GroupDevicePreset></Ableton>''')
            patch, report = drum.build_kit(xml, 'Example', root, root / 'assets', 'ffmpeg')
            pad, = patch['drumRack']['pads']
            self.assertEqual((pad['note'], pad['name'], pad['choke'], pad['gate']), (36, 'Kick', 2, False))
            data = pathlib.Path(pad['sample']).read_bytes()
            self.assertEqual(pad['sha256'], hashlib.sha256(data).hexdigest())
            rate, samples = drum.decode_wav(data)
            self.assertEqual((rate, len(samples)), (48000, 20))
            np.testing.assert_allclose(samples, signal[20:60:2] * .5, atol=1e-6)
            self.assertEqual(report['fidelity'], 'sample approximation')
            self.assertTrue(any('Eq8' in warning for warning in patch['drumRack']['limitations']))

    def test_chain_then_outer_instrument_before_sample_name(self):
        branch = ET.fromstring("""<DrumBranchPreset><Name Value="  "/><DevicePresets>
          <Preset><Device><Eq8><UserName Value="Color"/></Eq8></Device></Preset>
          <Preset><Device><InstrumentGroupDevice><UserName Value="Bass Drum"/></InstrumentGroupDevice></Device>
          <BranchPresets><InstrumentBranchPreset><DevicePresets><Preset><Device>
          <OriginalSimpler><UserName Value="Deep layer"/></OriginalSimpler>
          </Device></Preset></DevicePresets></InstrumentBranchPreset></BranchPresets>
          </Preset></DevicePresets></DrumBranchPreset>""")
        self.assertEqual(drum.pad_label(branch), 'Bass Drum')
        branch.find('Name').set('Value', 'My kick')
        self.assertEqual(drum.pad_label(branch), 'My kick')
        branch.find('Name').set('Value', '')
        branch.find('.//InstrumentGroupDevice/UserName').set('Value', '')
        self.assertIsNone(drum.pad_label(branch))

    def test_targeted_refresh_keeps_labels_for_other_kits(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = pathlib.Path(tmp) / 'catalog.json'
            first = dict(device='one', padNames={'36': 'Kick'}, fidelity='sample-only',
                         sourcePads=1, importedPads=1)
            second = dict(first, device='two', padNames={'37': 'Rimshot'})
            drum.write_inventory(path, [first, second])
            changed = dict(first, padNames={'36': 'Bass Drum'})
            summary = drum.write_inventory(path, [changed], merge=True)
            self.assertEqual(summary['racks'], 2)
            self.assertCountEqual(json.loads(path.read_bytes())['kits'], [changed, second])

    def test_direct_import_reports_one_content_addressed_device(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = pathlib.Path(tmp)
            core = root / 'Core Library'
            samples = core / 'Samples'
            samples.mkdir(parents=True)
            (samples / 'kick.wav').write_bytes(drum.wave_bytes(np.full((100, 2), .25)))
            rack = root / 'Outside Installed Library.adg'
            rack.write_text('''<Ableton MajorVersion="5"><GroupDevicePreset>
              <Device><DrumGroupDevice/></Device><BranchPresets>
              <DrumBranchPreset><ZoneSettings><ReceivingNote Value="invalid"/></ZoneSettings></DrumBranchPreset>
              <DrumBranchPreset><ZoneSettings><ReceivingNote Value="92"/></ZoneSettings>
              <DevicePresets><AbletonDevicePreset><Device><OriginalSimpler><Player>
              <MultiSampleMap><SampleParts><MultiSamplePart><SampleRef><DefaultDuration Value="100"/>
              <FileRef><RelativePath Value="Samples/kick.wav"/></FileRef>
              </SampleRef></MultiSamplePart></SampleParts></MultiSampleMap>
              </Player></OriginalSimpler></Device></AbletonDevicePreset></DevicePresets>
              </DrumBranchPreset></BranchPresets></GroupDevicePreset></Ableton>''')
            cmd = [sys.executable, str(SCRIPT), '--rack', str(rack), '--core', str(core),
                   '--output', str(root / 'devices'), '--assets', str(root / 'assets'),
                   '--report', str(root / 'report.json')]
            result = subprocess.run(cmd, text=True, capture_output=True, timeout=15)
            self.assertEqual(result.returncode, 0, result.stderr)
            reply = json.loads(result.stdout)
            self.assertEqual(set(reply), {'device'})
            device = pathlib.Path(reply['device'])
            self.assertEqual(device.parent, root / 'devices')
            encoded = device.read_bytes()
            self.assertIn(hashlib.sha256(encoded).hexdigest()[:12], device.name)
            patch = json.loads(encoded)
            self.assertEqual([pad['note'] for pad in patch['drumRack']['pads']], [36])
            self.assertTrue(any(item.startswith('Unassigned pad:') for item in patch['drumRack']['limitations']))
            self.assertFalse((root / 'report.json').exists())

            rack.write_text(rack.read_text().replace('<OriginalSimpler>',
                '<OriginalSimpler><UserName Value="Bass Drum"/>'))
            existing = drum.import_kit(rack, core, device.parent, root / 'assets', 'ffmpeg',
                                       preserve_installed=True)
            self.assertEqual(existing['padNames'], {'36': 'Bass Drum'})
            self.assertEqual(existing['device'], str(device))
            self.assertEqual(device.read_bytes(), encoded)
            self.assertEqual(list(device.parent.glob('*.ultra')), [device])
            fresh = drum.import_kit(rack, core, root / 'fresh', root / 'assets', 'ffmpeg')
            patch = json.loads(pathlib.Path(fresh['device']).read_bytes())
            self.assertEqual(patch['drumRack']['pads'][0]['name'], 'Bass Drum')

            rack.write_text('<Ableton MajorVersion="5"/>')
            result = subprocess.run(cmd, text=True, capture_output=True, timeout=15)
            self.assertNotEqual(result.returncode, 0)
            self.assertFalse(result.stdout)
            self.assertIn('expected one supported Live Drum Rack preset', result.stderr)

            rack.write_text('''<Ableton MajorVersion="5"><GroupDevicePreset>
              <Device><DrumGroupDevice/></Device><ReturnBranchPresets><ReturnBranchPreset/></ReturnBranchPresets>
              <BranchPresets><DrumBranchPreset><ZoneSettings><ReceivingNote Value="92"/></ZoneSettings>
              <DevicePresets><AbletonDevicePreset><Device><Drift/></Device></AbletonDevicePreset></DevicePresets>
              </DrumBranchPreset></BranchPresets></GroupDevicePreset></Ableton>''')
            result = subprocess.run(cmd, text=True, capture_output=True, timeout=15)
            self.assertNotEqual(result.returncode, 0)
            self.assertFalse(result.stdout)
            self.assertIn('no playable sample pads', result.stderr)
            self.assertIn('Unsupported device omitted: Drift.', result.stderr)


if __name__ == '__main__':
    unittest.main()
