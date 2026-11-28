
#!/bin/bash

npm version "$(../scripts/get_version.sh ../package.json)" --force --no-git-tag-version --silent

set -e  # Exit immediately if any command fails

rm -rf ./ui
rm -rf ./dist
mkdir -p ./dist

cd ..

rm -rf ./ui/*

# Cleanup old builds
# to preview: git clean -fdXn
cd server 
git clean -fdX
cd ..


mkdir -p ./ui/server/src
mkdir -p ./ui/server/dist
mkdir -p ./ui/server/connection_dbo
mkdir -p ./ui/server/scripts
mkdir -p ./ui/common
mkdir -p ./ui/client
mkdir -p ./ui/electron

cp -R ./.github ./ui/

cp -R ./electron/*.json ./ui/electron/

cp -R ./server/src ./ui/server/
cp -R ./server/sample_schemas ./ui/server/ 
cp -R ./common ./ui/
cp ./server/tsconfig.json ./ui/server/
cp ./server/.gitignore ./ui/server/
cp ./server/tslint.json ./ui/server/ 
cp ./server/licenses.json ./ui/server/
cp ./server/package.json ./ui/server/
cp ./server/package-lock.json ./ui/server/
cp ./server/scripts/copyCliDockerfiles.mjs ./ui/server/scripts/
cp ./Dockerfile ./DB.Dockerfile ./.prettierrc ./ui/

cd ./ui/server/

npm run build
cd ../../

cd ./client
npm run build

cd ..

mkdir -p ./ui/client/build
mkdir -p ./ui/client/public
mkdir -p ./ui/client/static

cp -R ./client/* ./ui/client/
rm -rf ./ui/client/node_modules

cp ./docker-compose.yml ./ui/
cp ./LICENSE ./LICENSE-EXCEPTION ./ui/
cp ./README.md ./ui/
cp ./PRIVACY ./ui/
cp ./server/.gitignore ./ui/
cp ./.env ./ui/ 

mv ./ui ./electron

cd ./electron/

npm ci
npm run build-tsc
