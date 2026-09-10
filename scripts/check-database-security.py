#!/usr/bin/env python3
"""Replay every migration and test real RLS in an isolated, disposable database."""
from pathlib import Path
import subprocess
import time
import uuid

ROOT = Path(__file__).resolve().parents[1]
NAME = 'opspilot-security-' + uuid.uuid4().hex[:10]
IMAGE = 'public.ecr.aws/supabase/postgres:17.6.1.143'


def sql(text, *, user='postgres'):
    result = subprocess.run(['docker', 'exec', '-i', NAME, 'psql', '-X', '-U', user,
                             '-d', 'postgres', '-v', 'ON_ERROR_STOP=1'],
                            input=text, text=True, capture_output=True)
    if result.returncode:
        raise RuntimeError(result.stderr)
    return result.stdout


def main():
    subprocess.run(['docker', 'run', '--detach', '--rm', '--name', NAME,
                    '--network', 'none', '-e', 'POSTGRES_HOST_AUTH_METHOD=trust',
                    IMAGE, 'postgres', '-D', '/var/lib/postgresql/data'],
                   check=True, capture_output=True)
    try:
        for _ in range(60):
            ready = subprocess.run(['docker', 'exec', NAME, 'pg_isready', '-h', '127.0.0.1'], capture_output=True)
            if ready.returncode == 0:
                break
            time.sleep(0.5)
        else:
            raise RuntimeError('Database did not start')
        # Supabase provisions pgvector as an extension administrator.
        sql('CREATE EXTENSION IF NOT EXISTS vector;', user='supabase_admin')
        migrations = sorted((ROOT / 'supabase/migrations').glob('*.sql'))
        for migration in migrations:
            try:
                sql('BEGIN;\n' + migration.read_text() + '\nCOMMIT;')
            except RuntimeError as error:
                raise RuntimeError(f'{migration.name}: {error}') from error
        # Forward repairs must also be safe on already-upgraded installations.
        sql((ROOT / 'supabase/migrations/20260910190000_security_runtime_repairs.sql').read_text())
        sql((ROOT / 'tests/security/database-hardening.sql').read_text())
        print(f'PASS: {len(migrations)} migrations, repair reapplication, tenant isolation, viewer permissions, internal ACLs, rate counters')
    finally:
        subprocess.run(['docker', 'stop', NAME], check=True, capture_output=True)


if __name__ == '__main__':
    main()
