"""Writes what the tests really did into the job summary: a green job says nothing by itself."""
import glob
import sys
import xml.etree.ElementTree as ET

total = failed = skipped = 0
lines = []
for path in glob.glob(sys.argv[1], recursive=True):
    for case in ET.parse(path).getroot().iter('testcase'):
        total += 1
        name = case.get('classname', '').rsplit('.', 1)[-1] + '.' + case.get('name', '')
        problem = case.find('failure')
        if problem is None:
            problem = case.find('error')
        if problem is not None and 'AssumptionViolatedException' in (problem.get('message') or problem.text or ''):
            skipped += 1
            lines.append(f'- skipped {name} (not meant for this device)')
        elif problem is not None:
            failed += 1
            lines.append(f'- FAILED {name}: {(problem.get("message") or problem.text or "").strip().splitlines()[0][:300]}')
        elif case.find('skipped') is not None:
            skipped += 1
            lines.append(f'- skipped {name}')
        else:
            lines.append(f'- passed {name}')

verdict = 'NO TEST RAN' if total == 0 else 'FAILED' if failed else 'passed'
print(f'### {sys.argv[2]}: {verdict} ({total} tests, {failed} failed, {skipped} skipped)\n')
print('\n'.join(sorted(lines)))
