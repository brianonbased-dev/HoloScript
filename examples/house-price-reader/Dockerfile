# Copyright 2026 Brian's AI Ride Contributors
# Licensed under the Apache License, Version 2.0. See LICENSE beside this file.
# Ported from fifteen-minute-ride (Apache 2.0); changes made: the
# listening address is set here, no data folder is set, and the license is
# copied in.
FROM python:3.13-slim
WORKDIR /app
COPY reader.py variants.py LICENSE /app/
# Inside the container only; publish it to your own computer with
# -p 127.0.0.1:8080:8080
ENV OWN_TAPE_HOST=0.0.0.0
CMD ["python", "-u", "reader.py"]
