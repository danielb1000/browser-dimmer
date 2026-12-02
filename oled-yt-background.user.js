// ==UserScript==
// @name         YouTube AMOLED Black (WOLED Safe)
// @match        https://www.youtube.com/*
// @run-at       document-start
// @grant        GM_addStyle
// ==/UserScript==

GM_addStyle(`
  html[dark], html[darker-dark-theme][dark] {
    --yt-spec-base-background: #000000 !important;
    --yt-spec-raised-background: #080808 !important;
    --yt-spec-menu-background: #0c0c0c !important;
    --yt-spec-additive-background: rgba(255, 255, 255, 0.06) !important;
    --yt-spec-outline-opaque: #1a1a1a !important;
    --yt-spec-text-primary: #dcdcdc !important;
  }

  ytd-app, #page-manager, ytd-watch-flexy {
    background-color: #000000 !important;
  }
`);
