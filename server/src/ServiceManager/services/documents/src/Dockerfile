# Use the official docling-serve image (CPU version by default)
# For GPU support, the service config will override with cu128 image 
ARG BASE_IMAGE=quay.io/docling-project/docling-serve:v1.34.0
FROM ${BASE_IMAGE}

EXPOSE 5001

ENV DOCLING_SERVE_HOST=0.0.0.0
ENV DOCLING_SERVE_PORT=5001
ENV DOCLING_SERVE_ENABLE_UI=1
ENV PYTHONUNBUFFERED=1

USER root

# Docling uses Writer to convert RTF files to DOCX before extracting text.
RUN dnf install -y --nodocs --setopt=install_weak_deps=False libreoffice-writer \
    && dnf clean all

COPY patch_layout_postprocessor.py patch_ocr_regions.py ./
RUN python patch_layout_postprocessor.py \
    && python patch_ocr_regions.py \
    && rm patch_layout_postprocessor.py patch_ocr_regions.py

CMD ["docling-serve", "run"]
