#!/usr/bin/env python3
"""
Pulls Let's Play Soccer's public facility info, standings and division schedules from
letsplaysoccer.com into sites/letsplaysoccer/data/ for the demo site.

Keeps team-level data only (team names, records, games, scores). Player names from the
leaderboards are not saved: they name real people, many of them kids.

    python3 sites/_scrape/letsplaysoccer.py            # every facility
    python3 sites/_scrape/letsplaysoccer.py 16 12 8    # just these facility ids
    python3 sites/_scrape/letsplaysoccer.py --info-only # hours and contact details only

One request at a time with a short pause between them.
"""
import json, re, sys, time, html, urllib.request
from pathlib import Path
from datetime import datetime, timezone

BASE = 'https://www.letsplaysoccer.com'
OUT = Path(__file__).resolve().parent.parent / 'letsplaysoccer' / 'data'
UA = 'Mozilla/5.0 (Macintosh; demo-site data refresh)'
PAUSE = 0.6
STATES = {'CA': 'California', 'CO': 'Colorado', 'ID': 'Idaho', 'KS': 'Kansas', 'MI': 'Michigan', 'OH': 'Ohio', 'OK': 'Oklahoma', 'TX': 'Texas', 'UT': 'Utah'}
DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']


def fetch(path, tries=3):
    for n in range(tries):
        try:
            req = urllib.request.Request(BASE + path, headers={'User-Agent': UA, 'Accept': 'text/html'})
            with urllib.request.urlopen(req, timeout=30) as r:
                body = r.read().decode('utf-8', 'replace')
            time.sleep(PAUSE)
            return body
        except Exception as e:
            if n == tries - 1:
                raise
            time.sleep(2 * (n + 1))


def rsc(page):
    """The React Server Components payload: the JSON strings pushed with self.__next_f.push([1, "..."])."""
    parts = []
    for m in re.finditer(r'self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)', page):
        parts.append(json.loads(m.group(1)))
    return ''.join(parts)


def grab(text, key, opener):
    """Decode the JSON value that follows "key": (an array or object)."""
    i = text.find(f'"{key}":{opener}')
    if i < 0:
        return None
    start = i + len(key) + 3
    value, _ = json.JSONDecoder().raw_decode(text[start:])
    return value


def facilities():
    page = fetch('/?lang=en')
    opts = re.findall(r'<option value="(\d+)"[^>]*>([^<]+)</option>', page)
    return [(int(v), html.unescape(t)) for v, t in opts]


def facility(fid, label=None):
    page = fetch(f'/{fid}?lang=en')
    f = grab(rsc(page), 'facility', '{') or {}
    if not f.get('FacilityName') and label:
        # No facility page yet (it shows the national home page): use the picker's "ST, City, Address".
        state, city, address = [x.strip() for x in (label.split(',', 2) + ['', ''])[:3]]
        f = {'FacilityName': city, 'City': city, 'State': state, 'Address': address, 'state_name': STATES.get(state, state), 'comingSoon': True}
    hours = []
    # Days are "Monday"… or ranges like "Weekdays" / "Weekends".
    for day, a, b in re.findall(r'<p[^>]*>([^<>]{2,40})<!-- --> from <!-- -->([^<]+)<!-- --> to <!-- -->([^<]+)</p>', page):
        hours.append({'day': ' '.join(html.unescape(day).split()), 'open': ' '.join(a.split()), 'close': ' '.join(b.split())})
    socials = sorted(set(re.findall(r'href="(https://(?:www\.)?(?:facebook|instagram|youtube|tiktok|x|twitter)\.com/[^"]+)"', page)))
    return {
        'id': fid,
        'name': f.get('FacilityName'),
        'longName': f.get('long_name'),
        'slug': f.get('url_name'),
        'city': f.get('City'),
        'state': f.get('State'),
        'stateName': f.get('state_name'),
        'address': f.get('Address'),
        'zip': f.get('Zip') or f.get('zip') or f.get('ZipCode'),
        'phone': f.get('phone_number'),
        'text': f.get('sms_phone_number'),
        'email': f.get('FacilityEmail'),
        'lat': f.get('latitude'),
        'lng': f.get('longitude'),
        'hours': hours,
        'socials': socials,
        'comingSoon': bool(f.get('comingSoon')),
    }


def score(result):
    m = re.match(r'\s*(\d+)\s*-\s*(\d+)', result or '')
    return (int(m.group(1)), int(m.group(2))) if m else (None, None)


def division(fid, d):
    text = rsc(fetch(f'/{fid}/facilityStandings/{d["UDivSeasonID"]}?lang=en'))
    teams = grab(text, 'teams', '[') or []
    games = grab(text, 'games', '[') or []
    out_games = []
    for g in games:
        hs, as_ = score(g.get('result'))
        home = (g.get('home_team') or {}).get('team_name')
        away = (g.get('visitor_team') or g.get('away_team') or {}).get('team_name')
        out_games.append({
            # Their times are local wall-clock times labelled as UTC; keep the wall clock.
            'at': (g.get('SchedGameDateTime') or '')[:16],
            'field': g.get('field_name') or (f'Field {g["Field"]}' if g.get('Field') else None),
            'home': home,
            'away': away,
            'hs': hs,
            'as': as_,
        })
    out_games.sort(key=lambda g: g['at'])
    return {
        'id': d['UDivSeasonID'],
        'name': d.get('DivisionName'),
        'code': d.get('DivisionCode'),
        'class': d.get('DivClass'),
        'season': d.get('Season'),
        'teams': [{
            'pos': t.get('position'), 'name': t.get('TeamName'), 'gp': t.get('gamesplayed'),
            'w': t.get('wins'), 'l': t.get('losses'), 't': t.get('ties'),
            'gf': t.get('goalsfor'), 'ga': t.get('goalsagainst'), 'pts': t.get('points'),
        } for t in sorted(teams, key=lambda t: t.get('position') or 99)],
        'games': out_games,
    }


def main(ids):
    OUT.mkdir(parents=True, exist_ok=True)
    all_fac = facilities()
    labels = dict(all_fac)
    todo = ids or [fid for fid, _ in all_fac]
    index = []
    idx_path = OUT / 'facilities.json'
    if ids and idx_path.exists():
        index = [f for f in json.loads(idx_path.read_text())['facilities'] if f['id'] not in ids]
    for fid in todo:
        info = facility(fid, labels.get(fid))
        info['label'] = labels.get(fid)
        lst = grab(rsc(fetch(f'/{fid}/facilityStandings?lang=en')), 'standings', '[') or []
        divs = []
        for n, d in enumerate(lst, 1):
            try:
                divs.append(division(fid, d))
            except Exception as e:
                print(f'  ! {fid}/{d.get("UDivSeasonID")}: {e}', file=sys.stderr)
            print(f'\r{info["name"]}: {n}/{len(lst)} divisions', end='', flush=True)
        print()
        scraped = datetime.now(timezone.utc).isoformat(timespec='minutes')
        (OUT / f'{fid}.json').write_text(json.dumps({**info, 'scrapedAt': scraped, 'divisions': divs}, separators=(',', ':')))
        games = sum(len(d['games']) for d in divs)
        index.append({**info, 'divisions': len(divs), 'teams': sum(len(d['teams']) for d in divs), 'games': games})
        index.sort(key=lambda f: (f['state'] or '', f['city'] or ''))
        idx_path.write_text(json.dumps({'scrapedAt': scraped, 'facilities': index}, indent=1))


def info_only():
    """Refresh facility details (hours, contact) in the saved files without re-fetching divisions."""
    idx_path = OUT / 'facilities.json'
    idx = json.loads(idx_path.read_text())
    for row in idx['facilities']:
        path = OUT / f'{row["id"]}.json'
        info = facility(row['id'], row.get('label'))
        info['label'] = row.get('label')
        data = json.loads(path.read_text())
        data.update(info)
        path.write_text(json.dumps(data, separators=(',', ':')))
        row.update(info)
        print(f'{info["name"]}: {len(info["hours"])} hours lines')
    idx['facilities'].sort(key=lambda f: (f['state'] or '', f['city'] or ''))
    idx_path.write_text(json.dumps(idx, indent=1))


if __name__ == '__main__':
    if '--info-only' in sys.argv:
        info_only()
    else:
        main([int(a) for a in sys.argv[1:]])
