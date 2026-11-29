FROM python:3.12-slim
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg fonts-montserrat fonts-bebas-neue fonts-lato curl ca-certificates && rm -rf /var/lib/apt/lists/*
# yt-dlp a besoin de deno pour lire toutes les qualités YouTube.
COPY --from=denoland/deno:bin /deno /usr/local/bin/deno
# Claude Code : sert seulement au mode abonnement (CLAUDE_CODE_OAUTH_TOKEN).
RUN curl -fsSL https://claude.ai/install.sh | bash
ENV PATH=/root/.local/bin:$PATH
# Détecteur de visages YuNet (OpenCV Zoo, licence MIT).
RUN mkdir -p /opt/models && curl -fsSL -o /opt/models/yunet.onnx \
    https://github.com/opencv/opencv_zoo/raw/main/models/face_detection_yunet/face_detection_yunet_2023mar.onnx
WORKDIR /app
COPY requirements.txt .
# PyTorch version processeur seul (Demucs) : sans cela pip installe la version CUDA, plusieurs Go.
RUN pip install --no-cache-dir torch torchaudio --index-url https://download.pytorch.org/whl/cpu
RUN pip install --no-cache-dir -r requirements.txt
# Emojis posés sur les mots forts (Noto Emoji, licence Apache 2.0) : même liste que EMOJIS dans render.py.
RUN mkdir -p /opt/emoji && for c in 1f4b0 1f525 1f602 1f480 1f631 2764 1f62d 1f3c6 1f680 1f914 1f4af 26a0 1f355 1f3ae 1f92f 1f4aa 1f440 1f389; do       curl -fsSL -o /opt/emoji/$c.png https://raw.githubusercontent.com/googlefonts/noto-emoji/v2.047/png/512/emoji_u$c.png; done
COPY . .
CMD ["python", "worker.py"]
