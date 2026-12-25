"""Navigate the shared shell before the existing native journey's control actions."""
import re
from gi.repository import Atspi


def install(ui, windows, select_device, activate_disclosure, observe_replace=None, observe_editor=None):
    click, text = ui.click, ui.text
    diagnostic = {'Audio backend', 'Audio device', 'Audio sample rate', 'Audio buffer frames',
                  'Audio callbacks', 'Audio stream errors', 'Audio failed', 'Audio status',
                  'Transport playing', 'Absolute frame', 'Rejected commands', 'Native generation',
                  'Stream diagnostics'}

    def expand(name, activate=click):
        control = ui.wait_for(name)
        if not control.get_state_set().contains(Atspi.StateType.EXPANDED):
            activate(name)

    def ensure_detail(tab, sentinel):
        # If an accessibility snapshot omits PRESSED, do not toggle a
        # visibly open panel shut while preparing a control.
        sentinels = (sentinel,) if isinstance(sentinel, str) else sentinel
        for name in sentinels:
            try:
                if ui.find(name).get_state_set().contains(Atspi.StateType.VISIBLE):
                    return
            except (AttributeError, StopIteration):
                pass
        if not ui.wait_for(tab).get_state_set().contains(Atspi.StateType.PRESSED):
            click(tab)

    def prepare(name):
        if windows.scope != 'Alive':
            return
        if name in ('New session', 'Open session', 'Save session', 'Save session as', 'Quit Alive'):
            expand('Application menu')
            expand('File menu')
            return
        if name in ('Seek beat', 'Seek transport', 'Transport length beats', 'Track column width'):
            expand('Transport and view options')
            return
        runtime = re.fullmatch(r'(.+) clip runtime', name)
        if runtime:
            # Runtime is a passive accessible output; reading it must not activate UI.
            return
        scene = re.fullmatch(r'Scene (\d+) (?:request|clips)', name)
        if scene:
            expand('Scene receipts')
            expand(f'Scene {next(value for value in scene.groups() if value)} receipt details')
            return
        if name in diagnostic or re.fullmatch(r'Track \d+ active voices', name):
            expand('Audio details', activate_disclosure or click)
            return
        device = (re.fullmatch(r'Edit .+ (?:instrument|effect \d+) in Ultra', name) or
                  re.fullmatch(r'Device active: .+ (?:instrument|effect \d+)', name) or
                  re.search(r' (?:base(?: slider)?|effective ownership)$', name) or
                  re.fullmatch(r'(?:Select|Bypass|Move|Remove|Replace) .+ (?:instrument|effect \d+)(?: earlier| later)?', name))
        notes = re.match(r'Note \d+ ', name)
        automation = ('automation enabled' in name or ' point' in name or
                      name in ('Automation target', 'Add automation lane'))
        source_actions = name in (
            'Create MIDI source', 'MIDI source', 'MIDI source name', 'MIDI source length',
            'Place source in range', 'Assign source to Session', 'Assign source to Session slot',
            'Create clip', 'Clip name', 'Duplicate destination', 'Duplicate clip',
            'Delete clip', 'Make source independent')
        launch_option = name in ('Clip Launch Quantization', 'Clip launch status')
        clip = notes or automation or source_actions or launch_option or name in (
            'Clip Start', 'Clip End',
            'Loop Position', 'Loop Length', 'Clip Loop',
            'Selected clip piano roll', 'Selected audio clip waveform',
            'Audio source BPM', 'Audio length in beats', 'Selected note velocity', 'Add note')
        track_action = re.fullmatch(r'(?:Open (.+) editor|Replace (.+) device|Remove (.+) track)', name)
        surface = (name in ('Alive audio settings', 'Add effect', 'Add instrument track') or device or clip or track_action or
                   re.fullmatch(r'(?:Pulse|Harmony|Track \d+) (?:gain|mute|solo)', name))
        if not surface:
            return
        details = ui.wait_for('Audio details')
        if details.get_state_set().contains(Atspi.StateType.EXPANDED):
            click('Audio details')
        if name in ('Add effect', 'Add instrument track'):
            expand('Add track or device')
        if device or clip:
            tab = 'Toggle Device view' if device else 'Toggle Clip view'
            ensure_detail(tab, (name, 'Device chain drop area') if device else 'Source / Clip')
            if launch_option:
                try:
                    option = ui.find('Toggle Launch options')
                    horizontal = option.get_state_set().contains(Atspi.StateType.VISIBLE)
                except (AttributeError, StopIteration):
                    horizontal = False
                if horizontal:
                    if not option.get_state_set().contains(Atspi.StateType.PRESSED):
                        (activate_disclosure or click)('Toggle Launch options')
                else:
                    expand('Launch', activate_disclosure or click)
            if notes:
                # The open Automation summary can cover the Note disclosure.
                inspector = ui.wait_for('Automation inspector')
                if inspector.get_state_set().contains(Atspi.StateType.EXPANDED):
                    (activate_disclosure or click)('Automation inspector')
                expand('Note inspector', activate_disclosure or click)
            if automation:
                expand('Automation inspector')
            if source_actions:
                expand('Source / Clip', activate_disclosure or click)
            elif name == 'Add note':
                # Its popup can cover the following Clip header in Arrangement.
                # Close it through the same disclosure a user would operate.
                source = ui.wait_for('Source / Clip')
                if source.get_state_set().contains(Atspi.StateType.EXPANDED):
                    click('Source / Clip')
        if track_action:
            track = next(value for value in track_action.groups() if value)
            column = ui.wait_for(track + ' track')
            summary = next(item for item in ui.walk(column) if item.get_name() == 'Device / track')
            if not summary.get_state_set().contains(Atspi.StateType.EXPANDED):
                Atspi.Component.grab_focus(summary)
                ui.keys('Return')

    def visible_click(name, observer=None):
        if windows.scope == 'Alive' and name in ('Clip detail', 'Devices detail'):
            tab = 'Toggle Clip view' if name == 'Clip detail' else 'Toggle Device view'
            ensure_detail(tab, 'Source / Clip' if name == 'Clip detail' else 'Device chain drop area')
            return
        if re.fullmatch(r'Select .+ (?:instrument|effect \d+)', name):
            return select_device(name)
        prepare(name)
        if observe_replace is not None and re.fullmatch(r'Replace .+ device', name):
            click(name, observer=observe_replace)
        elif observe_editor is not None and name == 'Open Pulse editor':
            click(name, observer=observe_editor)
        elif observer is not None:
            click(name, observer=observer)
        else:
            click(name)

    def visible_text(name, value):
        prepare(name)
        text(name, value)

    ui.click, ui.text = visible_click, visible_text
    return prepare
