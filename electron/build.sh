#!/bin/bash

set -eo pipefail

npm version "$(../scripts/get_version.sh ../package.json)" --allow-same-version --no-git-tag-version

rm -rf ./ui
rm -rf ./dist
mkdir -p ./dist

cd ..

npm ci

rm -rf ./ui

mkdir -p ./ui/client
mkdir -p ./ui/server/connection_dbo
mkdir -p ./ui/server/scripts
mkdir -p ./ui/electron

cp -R ./common ./ui/
cp -R ./server/src ./server/sample_schemas ./ui/server/
# Apply the checkout's ignore rules only to the staged copies.
git ls-files -z --others --ignored --exclude-standard --directory \
  -- common server/src server/sample_schemas |
  (cd ./ui && xargs -0 rm -rf --)

cp -R ./electron/*.json ./ui/electron/

cp ./server/tsconfig.json ./ui/server/
cp ./server/.gitignore ./ui/server/
cp ./server/tslint.json ./ui/server/ 
cp ./server/licenses.json ./ui/server/
cp ./server/package.json ./ui/server/
cp ./server/package-lock.json ./ui/server/
cp ./server/scripts/copyCliDockerfiles.mjs ./ui/server/scripts/
cp ./Dockerfile ./DB.Dockerfile ./broker.compose.yml ./.prettierrc ./ui/

cd ./ui/server/

npm run build
cd ../../

cd ./client
npm run build

cd ..

cp -R ./client/build ./client/static ./ui/client/
rm -rf ./ui/client/build/.maps

cp ./docker-compose.yml ./ui/
cp ./LICENSE ./LICENSE-EXCEPTION ./ui/
cp ./README.md ./ui/
cp ./PRIVACY ./ui/
cp ./server/.gitignore ./ui/

mv ./ui ./electron

cd ./electron/

npm ci
npm run build-tsc
