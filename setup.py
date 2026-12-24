"""설치 파일(.whl) 버전 = 만든 시각 (2026.11.4.1130) — python -m build 할 때마다 올라가서 pip install --upgrade로 새
파일이 들어가요. 나머지 정보는 pyproject.toml"""

import time

from setuptools import setup

t = time.localtime()
setup(version=f"{t.tm_year}.{t.tm_mon}.{t.tm_mday}.{t.tm_hour:02d}{t.tm_min:02d}")
