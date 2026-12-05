"""Test settings: local stand-ins for Redis/Postgres, a throwaway work folder, a fake Firebase project."""
import os
import tempfile

os.environ.update({"LOCAL_SERVICES": "true", "NC_WORK_DIR": tempfile.mkdtemp(prefix="nc-test-"),
                   "FIREBASE_PROJECT_ID": "test-project", "ADMIN_EMAILS": "admin@example.com"})
