#!/bin/sh
# usage: render.sh name
D=/home/anish-kumar/Code/Hackathons/burn-the-chat/app
google-chrome --headless=new --disable-gpu --hide-scrollbars --virtual-time-budget=6000 --window-size=1000,1300 --screenshot=$D/public/samples/$1.png file://$D/samples-src/$1.html 2>&1 | tail -1
ls -la $D/public/samples/$1.png
