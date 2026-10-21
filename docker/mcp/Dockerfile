FROM node:24@sha256:8530f76a96d88820d288761f022e318970dda93d01536919fbc16076b7983e63

# Install at build time so connecting clients do not need Node.js or npm.
RUN npm install --global supergateway@4.2.0 mcp-excalidraw-server@2.1.2 \
    && npm cache clean --force

USER node
WORKDIR /home/node

EXPOSE 8000
ENTRYPOINT ["supergateway"]
