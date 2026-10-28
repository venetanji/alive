#!/usr/bin/env python3
"""Focused-draft native scenarios; run only under the private desktop harness."""
import ctypes as C
import json
import os
from pathlib import Path
import re
import time

import check_canvas_desktop as ui
import check_documents_desktop as documents
from gi.repository import Atspi

output = ui.output
path = output / 'initial.ultra'
root_title = path.name + ' - Ultra'
trace = output / 'app.log'


def wait_until(predicate, message):
    for _ in range(120):
        value = predicate()
        if value:
            return value
        time.sleep(.1)
    raise AssertionError(message)


def records():
    lines = trace.read_text(errors='replace').splitlines()
    return [dict(re.findall(r'(event|owner|revision|scope|depth|token|code)=([\w]+)', line))
            for line in lines if line.startswith('ultra-document-trace ')]


def value(number, digits):
    control = ui.wait_for(f'number.legacy value, object {number}')
    assert Atspi.Component.grab_focus(control)
    ui.keys('Control_L', 'a')
    for digit in digits:
        ui.keys(digit)
    observed=Atspi.Text.get_text(control,0,-1)
    assert observed==digits, f'focused number {number} displays {observed!r}, expected {digits!r}'


def root():
    documents.focus(root_title)
    ui.wait_for('Editable patch canvas')


def save_and_wait(expected):
    ui.keys('Control_L', 's')
    wait_until(lambda: json.loads(path.read_text())['nodes'][0]['params']['value'] == expected,
               f'disk root value did not become {expected}')


def run_save_as():
    root();ui.keys('Control_L', 'e');value(1, '42')
    ui.keys('Control_L', 'Shift_L', 's')
    wait_until(lambda: any(record.get('event') == 'save_begin' and record.get('code') == '1' for record in records()), 'Save As did not start')
    def cancel_button():
        for frame in documents.app_frames():
            if frame.get_role_name() not in ('file chooser', 'dialog'):
                continue
            for element in ui.walk(frame):
                if element.get_name() in ('Cancel', '_Cancel') and 'Action' in element.get_interfaces():
                    return element
        return None
    assert Atspi.Action.do_action(wait_until(cancel_button, 'Save As picker did not open'), 0)
    wait_until(lambda: any(record.get('event') == 'save_cancel' for record in records()), 'Save As did not cancel')
    assert json.loads(path.read_text())['nodes'][0]['params']['value'] == 10
    root();save_and_wait(42)
    entries = records();commits = [entry for entry in entries if entry.get('event') == 'commit' and entry.get('code') == '1']
    assert len(commits) == 1, commits
    assert int(commits[0]['revision']) == int(commits[0]['token']) + 1, commits
    (output / 'focused-save-as.json').write_text(json.dumps({'records': entries, 'saved': json.loads(path.read_text())}, indent=2) + '\n')
    print('PASS focused Save As cancellation and subsequent Save', flush=True)


def double_click(name):
    control = ui.wait_for(name);rect = Atspi.Component.get_extents(control, Atspi.CoordType.SCREEN)
    assert ui.t.XTestFakeMotionEvent(ui.display, 0, rect.x + rect.width // 2, rect.y + rect.height // 2, 0)
    for _ in range(2):
        assert ui.t.XTestFakeButtonEvent(ui.display, 1, 1, 0)
        assert ui.t.XTestFakeButtonEvent(ui.display, 1, 0, 0)
        ui.x.XFlush(ui.display);time.sleep(.07)


def titles():
    return [frame.get_name().removeprefix('* ') for frame in documents.app_frames()]


def run_child():
    root();double_click('Select or drag p object 3')
    child = wait_until(lambda: next((title for title in titles() if 'boundary' in title and title != root_title), None), 'child window did not open')
    documents.focus(child);assert Atspi.Component.grab_focus(ui.wait_for('Editable patch canvas'))
    ui.keys('Control_L', 'e');value(13, '73')
    documents.native_menu('Close Window')
    wait_until(lambda: child not in titles(), 'child did not close')
    entries = records();commits = [entry for entry in entries if entry.get('event') == 'commit' and entry.get('code') == '1']
    assert len(commits) == 1 and int(commits[0]['revision']) == int(commits[0]['token']) + 1, commits
    ack = [entry for entry in entries if entry.get('event') == 'close_ack' and entry.get('code') == '1']
    assert ack and int(ack[-1]['revision']) == int(commits[0]['revision']), entries
    assert entries.index(commits[0]) < entries.index(ack[-1]), entries
    root();ui.keys('Control_L', 's')
    def saved():
        patch = json.loads(path.read_text())
        child_node = next(node for node in patch['nodes'] if node['id'] == 3)
        return patch if child_node['patcher']['nodes'][0]['params']['value'] == 73 else None
    patch = wait_until(saved, 'child value not saved into owner')
    (output / 'focused-child-close.json').write_text(json.dumps({'records': records(), 'saved': patch}, indent=2) + '\n')
    print('PASS focused child close flush, owner revision and Save', flush=True)


def run_linked():
    root();double_click('Select or drag p object 3')
    child=wait_until(lambda:next((title for title in titles() if 'boundary' in title and title!=root_title),None),'child window did not open')
    documents.focus(child);assert Atspi.Component.grab_focus(ui.wait_for('Editable patch canvas'))
    ui.keys('Control_L','e');value(13,'73')
    root();assert Atspi.Component.grab_focus(ui.wait_for('Editable patch canvas'))
    ui.keys('Control_L','e');value(1,'42');ui.keys('Control_L','s')
    def saved():
        patch=json.loads(path.read_text());nodes=patch['nodes'];child_node=next(node for node in nodes if node['id']==3)
        return patch if nodes[0]['params']['value']==42 and child_node['patcher']['nodes'][0]['params']['value']==73 else None
    patch=wait_until(saved,'linked edits did not both reach disk')
    entries=records();commits=[entry for entry in entries if entry.get('event')=='commit' and entry.get('code')=='1']
    assert len(commits)==2,entries
    assert [int(entry['revision']) for entry in commits]==[1,2],entries
    assert {entry['scope'] for entry in commits}=={'0','3'},entries
    assert all(int(entry['revision'])==int(entry['token'])+1 for entry in commits),entries
    assert next(entry for entry in entries if entry.get('event')=='save_done')['revision']=='2',entries
    (output/'focused-linked.json').write_text(json.dumps({'records':entries,'saved':patch},indent=2)+'\n')
    print('PASS linked root and child edits retain both revisions in saved owner',flush=True)


def run_quit():
    root();ui.click('File');ui.wait_for('Quit Ultra');ui.keys('Escape')
    root();ui.keys('Control_L', 'e');value(1, '42');ui.keys('Control_L', 'q')
    documents.focus('Unsaved Patch');ui.click('Cancel');root()
    assert json.loads(path.read_text())['nodes'][0]['params']['value'] == 10
    ui.keys('Control_L', 'q');documents.focus('Unsaved Patch');ui.click('Save')
    wait_until(lambda: json.loads(path.read_text())['nodes'][0]['params']['value'] == 42, 'Quit Save did not persist focused draft')
    entries=records();commits=[entry for entry in entries if entry.get('event')=='commit' and entry.get('code')=='1']
    assert len(commits)==1 and int(commits[0]['revision'])==int(commits[0]['token'])+1, entries
    assert any(entry.get('event')=='quit_prepare' for entry in entries),entries
    acks=[entry for entry in entries if entry.get('event')=='close_ack' and entry.get('code')=='1']
    assert acks and int(acks[0]['revision'])==int(commits[0]['revision']),entries
    assert entries.index(commits[0])<entries.index(acks[0]),entries
    def exited():
        status=Path(f'/proc/{ui.pid}/status')
        return not status.exists() or '\nState:\tZ' in status.read_text()
    wait_until(exited,'Quit did not exit the application')
    (output/'focused-quit.json').write_text(json.dumps({'records':entries,'saved':json.loads(path.read_text())},indent=2)+'\n')
    print('PASS focused Quit Cancel followed by Save',flush=True)


def run_quit_discard():
    root();ui.keys('Control_L','e');value(1,'42');ui.keys('Control_L','q')
    documents.focus('Unsaved Patch');ui.click('Discard')
    def exited():
        status=Path(f'/proc/{ui.pid}/status')
        return not status.exists() or '\nState:\tZ' in status.read_text()
    wait_until(exited,'Quit Discard did not exit the application')
    saved=json.loads(path.read_text());assert saved['nodes'][0]['params']['value']==10
    entries=records();commits=[entry for entry in entries if entry.get('event')=='commit' and entry.get('code')=='1']
    assert len(commits)==1 and int(commits[0]['revision'])==int(commits[0]['token'])+1,entries
    assert any(entry.get('event')=='close_ack' and entry.get('revision')==commits[0]['revision'] for entry in entries),entries
    (output/'focused-quit-discard.json').write_text(json.dumps({'records':entries,'saved':saved},indent=2)+'\n')
    print('PASS focused Quit Discard leaves disk unchanged',flush=True)


def run_close(discard=False):
    root();ui.keys('Control_L','e');value(1,'42');documents.native_menu('Close Window')
    documents.focus('Unsaved Patch')
    if not discard:
        ui.click('Cancel');root();assert json.loads(path.read_text())['nodes'][0]['params']['value']==10
        documents.native_menu('Close Window');documents.focus('Unsaved Patch')
    ui.click('Discard' if discard else 'Save')
    wait_until(lambda:root_title not in titles(),'owner did not close')
    saved=json.loads(path.read_text());assert saved['nodes'][0]['params']['value']==(10 if discard else 42)
    entries=records();commits=[entry for entry in entries if entry.get('event')=='commit' and entry.get('code')=='1']
    acks=[entry for entry in entries if entry.get('event')=='close_ack' and entry.get('code')=='1']
    assert len(commits)==1 and int(commits[0]['revision'])==int(commits[0]['token'])+1,entries
    assert acks and acks[0]['revision']==commits[0]['revision'] and entries.index(commits[0])<entries.index(acks[0]),entries
    (output/'focused-close.json').write_text(json.dumps({'records':entries,'saved':saved},indent=2)+'\n')
    print('PASS focused close '+('Discard' if discard else 'Cancel followed by Save'),flush=True)


def run_reopen():
    root();assert Atspi.Text.get_text(ui.wait_for('number.legacy value, object 1'),0,-1)=='42'
    double_click('Select or drag p object 3')
    child=wait_until(lambda:next((title for title in titles() if 'boundary' in title and title!=root_title),None),'child window did not reopen')
    documents.focus(child)
    assert Atspi.Text.get_text(ui.wait_for('number.legacy value, object 13'),0,-1)=='73'
    (output/'focused-reopen.json').write_text(json.dumps({'root':42,'child':73},indent=2)+'\n')
    print('PASS restarted owner and child display saved values',flush=True)


if __name__ == '__main__':
    scenario = os.environ['ULTRA_DRAFT_CASE']
    try:
        {'save-as': run_save_as, 'child': run_child, 'linked': run_linked, 'quit': run_quit,
         'quit-discard': run_quit_discard, 'close': run_close, 'close-discard': lambda:run_close(True), 'reopen':run_reopen}[scenario]()
    finally:
        ui.x.XCloseDisplay(ui.display)
