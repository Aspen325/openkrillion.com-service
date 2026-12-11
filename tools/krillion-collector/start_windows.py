"""Start a visible watch session with installed Edge on Windows."""
import subprocess
import sys

if __name__=='__main__':
    reference=input('Permission reference for collection (no passwords): ').strip()
    if not reference:
        raise SystemExit('Reference required')
    repo=input('Optional local OpenKrillion repo for a dry run (Enter to skip): ').strip().strip('"')
    choice=input('Enter for a visible game, 2 for daily completed reviews, 3 for daily guest timers: ').strip()
    if choice in ('','1'):
        command=[sys.executable,'daily.py','--watch']
    elif choice in ('2','3'):
        command=[sys.executable,'schedule_daily.py','--at',input('Daily New York time [18:00]: ').strip() or '18:00']
        if choice=='3':
            if input('This starts guest attempts and may record zero scores. Type GUEST to enable: ').strip()!='GUEST':
                raise SystemExit('Guest mode cancelled')
            command.append('--guest-timers')
    else:
        raise SystemExit('Unknown selection')
    command+=['--channel','msedge','--rights-reference='+reference]
    if repo:
        command+=['--repo',repo]
    sys.exit(subprocess.call(command))
