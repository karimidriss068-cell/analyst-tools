#!/bin/sh
# copies GPT instruction files into public/gpt so they are served on the site
set -e
cd "$(dirname "$0")/.."
mkdir -p public/gpt
cp gpt/*.md public/gpt/
