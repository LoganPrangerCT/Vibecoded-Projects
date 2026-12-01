"""Recover match joins only. Logs do not supply trustworthy final scoreboards."""
import re
from datetime import datetime, timedelta


def read_activity(folder):
    found = {}
    for path in folder.glob('Launch*.log'):
        try:
            lines = path.read_text(encoding='utf-8', errors='replace').splitlines()
        except OSError:
            continue
        started = None
        arena = None
        for line in lines:
            opened = re.fullmatch(r'Log: Log file open, (\d{2}/\d{2}/\d{4} \d{2}:\d{2}:\d{2})', line)
            if opened:
                started = datetime.strptime(opened[1], '%d/%m/%Y %H:%M:%S')
            loaded = re.search(r'Log: LoadMap: [\d.]+:\d+/([A-Za-z0-9_]+)\?', line)
            if 'Log: LoadMap:' in line:
                arena = loaded[1] if loaded else None
            match = re.fullmatch(r'\[([\d.]+)\] ScriptLog: MatchGUID: ([A-Fa-f0-9]{32})', line)
            if match and started and arena:
                guid = match[2].upper()
                found.setdefault(guid, dict(id=guid, date=(started+timedelta(seconds=float(match[1]))).astimezone().isoformat(),
                                           arena=arena, source='Local log · match joined'))
    return sorted(found.values(), key=lambda row: row['date'], reverse=True)
