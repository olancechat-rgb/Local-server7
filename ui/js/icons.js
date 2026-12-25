/*
 * Classic Silver icon set — every icon is a local inline SVG symbol, so the
 * whole interface renders with zero network access and zero external assets.
 * Usage:  icon('home')  ->  <svg class="ico"><use href="#i-home"/></svg>
 */

const S = (id, body, vb = '0 0 32 32') => `<symbol id="i-${id}" viewBox="${vb}">${body}</symbol>`

export const SPRITE = `
<svg xmlns="http://www.w3.org/2000/svg" width="0" height="0" style="position:absolute;left:-9999px;top:-9999px" aria-hidden="true">
${[
  /* ---------------------------------------------------------------- brand */
  S('logo', `
    <defs>
      <linearGradient id="lg-a" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f5504f"/><stop offset=".5" stop-color="#e3202a"/><stop offset="1" stop-color="#c2111c"/></linearGradient>
    </defs>
    <polygon points="32,1.6 58.5,16 58.5,47 32,61.6 5.5,47 5.5,16" fill="url(#lg-a)" stroke="#930d18" stroke-width="1.8" stroke-linejoin="round"/>
    <polygon points="32,1.6 58.5,16 32,30.5 5.5,16" fill="#ffffff" opacity=".13"/>
    <polygon points="58.5,16 58.5,47 32,61.6 32,30.5" fill="#000000" opacity=".10"/>
    <g font-family="'Segoe UI', 'Trebuchet MS', Arial, sans-serif" font-weight="800" fill="#ffffff" text-anchor="middle">
      <text x="21.5" y="45.5" font-size="33" fill="#8e0c16" opacity=".5" transform="translate(1.2 1.4)">L</text>
      <text x="21.5" y="45.5" font-size="33">L</text>
      <text x="44" y="41.5" font-size="23" font-style="italic" fill="#8e0c16" opacity=".5" transform="translate(1.1 1.3)">S</text>
      <text x="44" y="41.5" font-size="23" font-style="italic">S</text>
    </g>
  `, '0 0 64 64'),

  /* ------------------------------------------------------------- sidebar */
  S('home', `
    <defs><linearGradient id="i-home-r" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f0654c"/><stop offset="1" stop-color="#b2241c"/></linearGradient>
    <linearGradient id="i-home-w" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff8e6"/><stop offset="1" stop-color="#e6d5ae"/></linearGradient></defs>
    <rect x="21" y="4" width="4" height="8" fill="#a4492c" stroke="#6e2c16" stroke-width=".8"/>
    <path d="M16 3.2 L30 14.6 L26.6 14.6 L16 6.6 L5.4 14.6 L2 14.6 Z" fill="url(#i-home-r)" stroke="#7c1c12" stroke-width="1" stroke-linejoin="round"/>
    <rect x="6.6" y="14.2" width="18.8" height="14" fill="url(#i-home-w)" stroke="#8a7a58" stroke-width="1"/>
    <rect x="13.4" y="19" width="5.2" height="9.2" fill="#3a70c4" stroke="#1c3f7e" stroke-width=".9"/>
    <rect x="8.6" y="17" width="3.2" height="3.2" fill="#bfe1ff" stroke="#4a6d98" stroke-width=".7"/>
    <rect x="20.2" y="17" width="3.2" height="3.2" fill="#bfe1ff" stroke="#4a6d98" stroke-width=".7"/>
  `),

  S('globe', `
    <defs><radialGradient id="i-globe-g" cx=".36" cy=".3" r=".82"><stop offset="0" stop-color="#9fd4ff"/><stop offset=".38" stop-color="#3b8de6"/><stop offset=".82" stop-color="#1458b4"/><stop offset="1" stop-color="#0b3a82"/></radialGradient></defs>
    <circle cx="16" cy="16" r="13.2" fill="url(#i-globe-g)" stroke="#0c3a7e" stroke-width="1.4"/>
    <g fill="none" stroke="#d6edff" stroke-width="1.15" opacity=".9">
      <ellipse cx="16" cy="16" rx="5.8" ry="13"/>
      <ellipse cx="16" cy="16" rx="11" ry="13"/>
      <line x1="3" y1="16" x2="29" y2="16"/>
      <path d="M4.8 9.5 C9 11.4 23 11.4 27.2 9.5"/>
      <path d="M4.8 22.5 C9 20.6 23 20.6 27.2 22.5"/>
    </g>
    <ellipse cx="11" cy="9" rx="4.6" ry="2.6" fill="#ffffff" opacity=".22" transform="rotate(-28 11 9)"/>
  `),

  S('box', `
    <defs><linearGradient id="i-box-t" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffeaa8"/><stop offset="1" stop-color="#e8b955"/></linearGradient>
    <linearGradient id="i-box-f" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e9b95c"/><stop offset="1" stop-color="#b9852e"/></linearGradient>
    <linearGradient id="i-box-s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#c99a3f"/><stop offset="1" stop-color="#8f651e"/></linearGradient></defs>
    <polygon points="16,3 28,8.6 16,14.2 4,8.6" fill="url(#i-box-t)" stroke="#8a611d" stroke-width="1"/>
    <polygon points="4,8.6 16,14.2 16,28.4 4,22.6" fill="url(#i-box-f)" stroke="#8a611d" stroke-width="1"/>
    <polygon points="28,8.6 16,14.2 16,28.4 28,22.6" fill="url(#i-box-s)" stroke="#8a611d" stroke-width="1"/>
    <polygon points="16,3 21.5,5.6 9.5,11.2 4,8.6" fill="#fff3c9" opacity=".55"/>
    <path d="M16 14.2 v14" stroke="#7c5717" stroke-width="1" opacity=".6"/>
    <rect x="19.5" y="17.2" width="4.2" height="2.6" fill="#f6e3a6" opacity=".8" transform="skewY(24) translate(0 -9.5)"/>
  `),

  S('puzzle', `
    <defs><linearGradient id="i-puz-g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#8fe35c"/><stop offset=".55" stop-color="#45b032"/><stop offset="1" stop-color="#237a1f"/></linearGradient></defs>
    <path d="M8 12 H13.2 a3.4 3.4 0 1 1 5.8 0 H24 V17 a3.3 3.3 0 1 1 0 6 V26 H18.8 a3.3 3.3 0 1 0 -6 0 H8 V21.5 a3.3 3.3 0 1 0 0 -6 Z" fill="url(#i-puz-g)" stroke="#1d5f19" stroke-width="1.3" stroke-linejoin="round"/>
    <path d="M9.5 13.4 H14 M20 13.4 H22.6" stroke="#d8ffc2" stroke-width="1.4" stroke-linecap="round" opacity=".8"/>
  `),

  S('database', `
    <defs><linearGradient id="i-db-s" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#2f6fd0"/><stop offset=".45" stop-color="#6fb2f2"/><stop offset="1" stop-color="#1d4fa4"/></linearGradient>
    <linearGradient id="i-db-t" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#a9d6ff"/><stop offset="1" stop-color="#3d82dd"/></linearGradient></defs>
    <path d="M6 8.2 v4.4 c0 2 4.5 3.4 10 3.4 s10 -1.4 10 -3.4 V8.2 Z" fill="url(#i-db-s)" stroke="#123a7c" stroke-width="1.2"/>
    <path d="M6 14.6 v4.4 c0 2 4.5 3.4 10 3.4 s10 -1.4 10 -3.4 v-4.4 Z" fill="url(#i-db-s)" stroke="#123a7c" stroke-width="1.2"/>
    <path d="M6 21 v4.2 c0 2 4.5 3.4 10 3.4 s10 -1.4 10 -3.4 V21 Z" fill="url(#i-db-s)" stroke="#123a7c" stroke-width="1.2"/>
    <ellipse cx="16" cy="8.2" rx="10" ry="3.9" fill="url(#i-db-t)" stroke="#123a7c" stroke-width="1.2"/>
    <ellipse cx="16" cy="8.2" rx="6.6" ry="2.2" fill="none" stroke="#e3f2ff" stroke-width="1" opacity=".85"/>
  `),

  S('tools', `
    <defs><linearGradient id="i-tl-m" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f2f5f8"/><stop offset=".5" stop-color="#a9b4c2"/><stop offset="1" stop-color="#697686"/></linearGradient>
    <linearGradient id="i-tl-r" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f4d78a"/><stop offset=".5" stop-color="#d79a2d"/><stop offset="1" stop-color="#9a6412"/></linearGradient></defs>
    <g transform="rotate(-38 16 16)"><rect x="13.4" y="8" width="5.2" height="18.5" rx="2" fill="url(#i-tl-m)" stroke="#46515f" stroke-width="1.1"/><path d="M10.4 3.6 h11.2 v3.6 a5.6 3.4 0 0 1 -11.2 0 Z" fill="url(#i-tl-m)" stroke="#46515f" stroke-width="1.1"/><rect x="15" y="3.6" width="2" height="3.4" fill="#e9eef3" stroke="#46515f" stroke-width=".6"/></g>
    <g transform="rotate(38 16 16)"><rect x="13.6" y="9.5" width="4.8" height="4.4" rx="1.6" fill="url(#i-tl-r)" stroke="#7a4d09" stroke-width="1.1"/><rect x="14.2" y="13.6" width="3.6" height="12.4" rx="1.5" fill="url(#i-tl-r)" stroke="#7a4d09" stroke-width="1.1"/><path d="M14.2 26 l1.8 2.6 1.8 -2.6 Z" fill="#c8d1dc" stroke="#46515f" stroke-width=".9"/></g>
  `),

  S('terminal', `
    <defs><linearGradient id="i-term-b" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2b3038"/><stop offset="1" stop-color="#05070a"/></linearGradient></defs>
    <rect x="3" y="4.6" width="26" height="22.8" rx="2.6" fill="url(#i-term-b)" stroke="#6d7683" stroke-width="1.6"/>
    <rect x="4.6" y="6.2" width="22.8" height="4.8" rx="1.2" fill="#3d4552" stroke="#7f8896" stroke-width=".8"/>
    <path d="M8 16 l3.4 3 -3.4 3" fill="none" stroke="#4fe06a" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
    <rect x="13.6" y="20.2" width="6" height="2" rx="1" fill="#4fe06a"/>
    <path d="M8.6 9.4 h2 M12 9.4 h2" stroke="#aab3c0" stroke-width="1.2" stroke-linecap="round"/>
  `),

  S('git', `
    <defs><linearGradient id="i-git-b" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ff8a5c"/><stop offset=".5" stop-color="#f0512a"/><stop offset="1" stop-color="#b7260c"/></linearGradient></defs>
    <rect x="6.2" y="6.2" width="19.6" height="19.6" rx="4.4" transform="rotate(45 16 16)" fill="url(#i-git-b)" stroke="#8f1c09" stroke-width="1.2"/>
    <g fill="none" stroke="#fff" stroke-width="1.9" stroke-linecap="round">
      <path d="M11.6 20.4 L20.4 11.6"/>
      <path d="M13.6 13.6 l-2.1 -2.1 a1.7 1.7 0 1 1 2.1 -2.1 a1.7 1.7 0 1 1 2.1 2.1 l1.7 1.7"/>
    </g>
    <circle cx="20.6" cy="20.6" r="2.1" fill="#fff"/>
    <circle cx="20.4" cy="11.6" r="2" fill="#fff"/>
    <circle cx="11.8" cy="20.2" r="2" fill="#fff"/>
  `),

  S('ai', `
    <defs><linearGradient id="i-ai-b" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#c4ecff"/><stop offset=".5" stop-color="#4aa8f0"/><stop offset="1" stop-color="#1f5fc0"/></linearGradient></defs>
    <path d="M16 2.6 l3.1 8.3 8.3 3.1 -8.3 3.1 -3.1 8.3 -3.1 -8.3 -8.3 -3.1 8.3 -3.1 z" fill="url(#i-ai-b)" stroke="#1a4f9e" stroke-width="1.1" stroke-linejoin="round"/>
    <path d="M25 20.6 l1.5 3.9 3.9 1.5 -3.9 1.5 -1.5 3.9 -1.5 -3.9 -3.9 -1.5 3.9 -1.5 z" fill="#7fc8ff" stroke="#1a4f9e" stroke-width=".9" stroke-linejoin="round"/>
    <path d="M6.6 21.4 l1.1 2.9 2.9 1.1 -2.9 1.1 -1.1 2.9 -1.1 -2.9 -2.9 -1.1 2.9 -1.1 z" fill="#a5dcff" stroke="#1a4f9e" stroke-width=".8" stroke-linejoin="round"/>
  `),

  S('php', `
    <defs><linearGradient id="i-php-o" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8f9df0"/><stop offset=".5" stop-color="#5a64c4"/><stop offset="1" stop-color="#343b8e"/></linearGradient></defs>
    <ellipse cx="16" cy="16" rx="13.6" ry="8.4" fill="url(#i-php-o)" stroke="#262b6e" stroke-width="1.4"/>
    <ellipse cx="16" cy="14.6" rx="11.4" ry="6.4" fill="none" stroke="#c9d2ff" stroke-width="1" opacity=".55"/>
    <text x="16" y="19.5" text-anchor="middle" font-family="Segoe UI, Arial" font-weight="800" font-style="italic" font-size="10.6" fill="#fff">php</text>
  `),

  S('node', `
    <defs><linearGradient id="i-node-g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#a4e77a"/><stop offset=".5" stop-color="#5faa35"/><stop offset="1" stop-color="#367a1c"/></linearGradient></defs>
    <path d="M16 2.2 L28.4 9.4 V22.6 L16 29.8 L3.6 22.6 V9.4 Z" fill="url(#i-node-g)" stroke="#245a10" stroke-width="1.5" stroke-linejoin="round"/>
    <path d="M16 4.4 L26.4 10.4" stroke="#e2ffcc" stroke-width="1.3" opacity=".65" fill="none"/>
    <text x="16" y="20.4" text-anchor="middle" font-family="Segoe UI, Arial" font-weight="800" font-size="11" fill="#fff">JS</text>
  `),

  S('python', `
    <defs><linearGradient id="i-py-b" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#6fb7e8"/><stop offset=".55" stop-color="#3a7fc4"/><stop offset="1" stop-color="#245a97"/></linearGradient>
    <linearGradient id="i-py-y" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffe27a"/><stop offset=".6" stop-color="#f2c133"/><stop offset="1" stop-color="#c89317"/></linearGradient></defs>
    <path d="M15.6 3.2 c-4.8 0 -5 2 -5 3.6 v2.7 h5.2 v1.3 H8.4 c-3.2 0 -5.2 1.9 -5.2 5.5 0 3.4 1.7 5.4 4.8 5.4 h2.6 v-3 c0 -2.6 2.2 -4.8 4.9 -4.8 h5.2 c2.4 0 4.2 -1.9 4.2 -4.3 V6.8 c0 -2.2 -1.8 -3.6 -4.8 -3.6 z" fill="url(#i-py-b)" stroke="#1c4a80" stroke-width="1"/>
    <circle cx="13.4" cy="6.8" r="1.15" fill="#fff"/>
    <path d="M16.4 28.8 c4.8 0 5 -2 5 -3.6 v-2.7 h-5.2 v-1.3 h7.4 c3.2 0 5.2 -1.9 5.2 -5.5 0 -3.4 -1.7 -5.4 -4.8 -5.4 h-2.6 v3 c0 2.6 -2.2 4.8 -4.9 4.8 h-5.2 c-2.4 0 -4.2 1.9 -4.2 4.3 v2.8 c0 2.2 1.8 3.6 4.8 3.6 z" fill="url(#i-py-y)" stroke="#9a6c0d" stroke-width="1"/>
    <circle cx="18.6" cy="25.2" r="1.15" fill="#fff"/>
  `),

  S('code', `
    <defs><linearGradient id="i-code-b" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8fc7ff"/><stop offset=".5" stop-color="#3d82dd"/><stop offset="1" stop-color="#1c4fa3"/></linearGradient></defs>
    <path d="M9.4 9.4 L2.6 16 l6.8 6.6" fill="none" stroke="url(#i-code-b)" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M22.6 9.4 L29.4 16 l-6.8 6.6" fill="none" stroke="url(#i-code-b)" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M18.6 6.4 L13.4 25.6" fill="none" stroke="url(#i-code-b)" stroke-width="3.4" stroke-linecap="round"/>
  `),

  S('chart', `
    <defs><linearGradient id="i-ch-g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#9be867"/><stop offset="1" stop-color="#2f9a2c"/></linearGradient>
    <linearGradient id="i-ch-b" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#9fd0ff"/><stop offset="1" stop-color="#2f6fd0"/></linearGradient>
    <linearGradient id="i-ch-y" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff0a0"/><stop offset="1" stop-color="#e0a81a"/></linearGradient></defs>
    <rect x="3" y="3" width="26" height="26" rx="3" fill="#f4f6f8" stroke="#8e98a6" stroke-width="1.2"/>
    <rect x="7" y="17" width="4.4" height="8.6" fill="url(#i-ch-g)" stroke="#1d6b1c" stroke-width=".8"/>
    <rect x="13.8" y="12" width="4.4" height="13.6" fill="url(#i-ch-b)" stroke="#174a94" stroke-width=".8"/>
    <rect x="20.6" y="7" width="4.4" height="18.6" fill="url(#i-ch-y)" stroke="#8f6a0a" stroke-width=".8"/>
  `),

  S('shield', `
    <defs><linearGradient id="i-sh-g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#8fc3ff"/><stop offset=".45" stop-color="#3579d8"/><stop offset="1" stop-color="#143f8e"/></linearGradient></defs>
    <path d="M16 2.8 L27.4 7 v8.6 c0 6.5 -4.4 11.2 -11.4 13.6 C8.9 26.8 4.6 22.1 4.6 15.6 V7 Z" fill="url(#i-sh-g)" stroke="#0f346f" stroke-width="1.4" stroke-linejoin="round"/>
    <path d="M16 5 L25 8.3 v7.2 c0 5.2 -3.4 9 -9 11.2" fill="none" stroke="#ffffff" stroke-width="1.2" opacity=".4"/>
    <path d="M10.6 16.2 l3.6 3.7 7.2 -7.6" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>
  `),

  S('gear', `
    <defs><linearGradient id="i-gear-g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e9eef4"/><stop offset=".45" stop-color="#9fabb9"/><stop offset="1" stop-color="#5b6878"/></linearGradient></defs>
    <path d="M16 3.2 l2.3 3.2 3.7 -1.2 1 3.8 3.9 .3 -.4 3.9 3.4 1.9 -1.9 3.4 1.9 3.4 -3.4 1.9 .4 3.9 -3.9 .3 -1 3.8 -3.7 -1.2 -2.3 3.2 -2.3 -3.2 -3.7 1.2 -1 -3.8 -3.9 -.3 .4 -3.9 -3.4 -1.9 1.9 -3.4 -1.9 -3.4 3.4 -1.9 -.4 -3.9 3.9 -.3 1 -3.8 3.7 1.2 Z" fill="url(#i-gear-g)" stroke="#3e4a5a" stroke-width="1.2" stroke-linejoin="round"/>
    <circle cx="16" cy="16" r="5.6" fill="#435063" stroke="#2c3644" stroke-width="1.2"/>
    <circle cx="16" cy="16" r="2.4" fill="#cdd6e1"/>
    <path d="M10 8.6 a9 9 0 0 1 9 -3" fill="none" stroke="#ffffff" stroke-width="1.4" opacity=".55" stroke-linecap="round"/>
  `),

  S('info', `
    <defs><radialGradient id="i-info-g" cx=".36" cy=".3" r=".8"><stop offset="0" stop-color="#9fd0ff"/><stop offset=".45" stop-color="#3a86e0"/><stop offset="1" stop-color="#15479a"/></radialGradient></defs>
    <circle cx="16" cy="16" r="13.2" fill="url(#i-info-g)" stroke="#0e367a" stroke-width="1.4"/>
    <circle cx="16" cy="9.6" r="2.2" fill="#fff"/>
    <rect x="13.9" y="13.4" width="4.2" height="10.4" rx="1.4" fill="#fff"/>
  `),

  /* ----------------------------------------------------------- headers */
  S('orb', `
    <defs><radialGradient id="i-orb-g" cx=".36" cy=".32" r=".72"><stop offset="0" stop-color="#e2ffd6"/><stop offset=".32" stop-color="#6fe24a"/><stop offset=".72" stop-color="#22a52f"/><stop offset="1" stop-color="#0f6a1c"/></radialGradient></defs>
    <circle cx="16" cy="16" r="12.6" fill="url(#i-orb-g)" stroke="#0c5a17" stroke-width="1.3"/>
    <ellipse cx="12" cy="10.4" rx="5" ry="3" fill="#ffffff" opacity=".55" transform="rotate(-28 12 10.4)"/>
  `),

  S('orb-gray', `
    <defs><radialGradient id="i-orbgray-g" cx=".36" cy=".32" r=".72"><stop offset="0" stop-color="#f2f4f6"/><stop offset=".5" stop-color="#a9b1bc"/><stop offset="1" stop-color="#68727f"/></radialGradient></defs>
    <circle cx="16" cy="16" r="12.6" fill="url(#i-orbgray-g)" stroke="#525c68" stroke-width="1.3"/>
    <ellipse cx="12" cy="10.4" rx="5" ry="3" fill="#ffffff" opacity=".5" transform="rotate(-28 12 10.4)"/>
  `),

  S('orb-amber', `
    <defs><radialGradient id="i-orbamber-g" cx=".36" cy=".32" r=".72"><stop offset="0" stop-color="#fff3c4"/><stop offset=".45" stop-color="#f7b733"/><stop offset="1" stop-color="#b56c05"/></radialGradient></defs>
    <circle cx="16" cy="16" r="12.6" fill="url(#i-orbamber-g)" stroke="#8f5403" stroke-width="1.3"/>
    <ellipse cx="12" cy="10.4" rx="5" ry="3" fill="#ffffff" opacity=".55" transform="rotate(-28 12 10.4)"/>
  `),

  S('star', `
    <defs><linearGradient id="i-star-g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff7b0"/><stop offset=".5" stop-color="#ffd23c"/><stop offset="1" stop-color="#d98e0a"/></linearGradient></defs>
    <path d="M16 2.4 l4.2 8.6 9.5 1.4 -6.9 6.7 1.6 9.5 L16 23.9 7.6 28.6 9.2 19.1 2.3 12.4 11.8 11 Z" fill="url(#i-star-g)" stroke="#a86a05" stroke-width="1.3" stroke-linejoin="round"/>
    <path d="M16 5.6 l2.6 5.4" stroke="#fffbd6" stroke-width="1.6" stroke-linecap="round" opacity=".9"/>
  `),

  S('gauge', `
    <defs><linearGradient id="i-ga-r" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#eef2f6"/><stop offset=".5" stop-color="#9fabb9"/><stop offset="1" stop-color="#5d6a7a"/></linearGradient>
    <linearGradient id="i-ga-b" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#5aa7f2"/><stop offset="1" stop-color="#1c55ac"/></linearGradient></defs>
    <circle cx="16" cy="16" r="13.2" fill="url(#i-ga-r)" stroke="#3d4858" stroke-width="1.3"/>
    <circle cx="16" cy="16" r="9.4" fill="#f4f7fa" stroke="#6d7988" stroke-width="1.1"/>
    <path d="M8 19 A8.4 8.4 0 1 1 24 19" fill="none" stroke="url(#i-ga-b)" stroke-width="3.4" stroke-linecap="round"/>
    <path d="M16 16 L20.6 10.6" stroke="#c22a2a" stroke-width="2" stroke-linecap="round"/>
    <circle cx="16" cy="16" r="2" fill="#3d4858"/>
  `),

  S('log', `
    <defs><linearGradient id="i-log-p" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#cdd7e4"/></linearGradient>
    <linearGradient id="i-log-b" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#6fb2f2"/><stop offset="1" stop-color="#2058ae"/></linearGradient></defs>
    <rect x="6" y="4" width="20" height="25" rx="2" fill="url(#i-log-p)" stroke="#637083" stroke-width="1.3"/>
    <rect x="9.4" y="2.2" width="13.2" height="4.6" rx="1.6" fill="#3a4a60" stroke="#273445" stroke-width="1"/>
    <g stroke="#3d6fb8" stroke-width="2" stroke-linecap="round"><path d="M10 12.4 h12"/><path d="M10 16.4 h12"/><path d="M10 20.4 h9"/></g>
  `),

  S('bolt', `
    <defs><linearGradient id="i-bolt-g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff9a8"/><stop offset=".5" stop-color="#ffd21e"/><stop offset="1" stop-color="#e08a00"/></linearGradient></defs>
    <path d="M18.4 2.4 L6.4 17.6 h7.2 L11 29.6 25.8 12.8 h-7.4 Z" fill="url(#i-bolt-g)" stroke="#9a5c00" stroke-width="1.3" stroke-linejoin="round"/>
  `),

  S('clock', `
    <circle cx="16" cy="16" r="12.2" fill="#f7f9fb" stroke="#3d4858" stroke-width="2"/>
    <circle cx="16" cy="16" r="9.4" fill="#ffffff" stroke="#aab4c0" stroke-width="1"/>
    <path d="M16 8.6 V16 l5.2 3.2" fill="none" stroke="#1b1b1b" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
    <g stroke="#4a5564" stroke-width="1.3"><path d="M16 5.4 v1.6"/><path d="M16 25 v1.6"/><path d="M5.4 16 h1.6"/><path d="M25 16 h1.6"/></g>
  `),

  /* ---------------------------------------------------------- services */
  S('redis', `
    <defs><linearGradient id="i-redis-a" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ff8a75"/><stop offset=".5" stop-color="#e23b2c"/><stop offset="1" stop-color="#9d1a10"/></linearGradient>
    <linearGradient id="i-redis-b" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffb3a3"/><stop offset=".5" stop-color="#f2554a"/><stop offset="1" stop-color="#b6271b"/></linearGradient></defs>
    <g stroke="#7c140c" stroke-width="1.1" stroke-linejoin="round">
      <path d="M4.6 21.4 l11.4 -4.6 11.4 4.6 -11.4 4.6 z" fill="url(#i-redis-a)"/>
      <path d="M4.6 16.4 l11.4 -4.6 11.4 4.6 -11.4 4.6 z" fill="url(#i-redis-b)"/>
      <path d="M4.6 11.4 l11.4 -4.6 11.4 4.6 -11.4 4.6 z" fill="url(#i-redis-a)"/>
      <path d="M4.6 6.6 l11.4 -4.4 11.4 4.4 -11.4 4.6 z" fill="url(#i-redis-b)"/>
    </g>
    <g fill="#ffe1da" opacity=".85"><circle cx="9.4" cy="7.2" r="1.1"/><circle cx="15.8" cy="5.4" r="1.1"/><circle cx="22" cy="7.4" r="1.1"/></g>
  `),

  /* --------------------------------------------------------- quick apps */
  S('laravel', `
    <g fill="none" stroke="#f0533f" stroke-width="1.9" stroke-linejoin="round" stroke-linecap="round">
      <path d="M4 10.6 L10.4 7.2 L16.8 10.6 V17.6 L23.6 21.2 L23.6 14 L17.2 10.6 V3.8 L10.8 0.6"/>
      <path d="M4 10.6 V18 L10.4 21.6 L16.8 17.9 V10.6"/>
      <path d="M10.4 21.6 V14 L16.8 10.6"/>
      <path d="M23.6 21.2 L30 17.6 V10.8 L23.6 14"/>
      <path d="M10.4 14 L4 10.6"/>
    </g>
  `),

  S('wordpress', `
    <defs><linearGradient id="i-wp-g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5aa6e0"/><stop offset=".5" stop-color="#21759b"/><stop offset="1" stop-color="#114e6c"/></linearGradient></defs>
    <circle cx="16" cy="16" r="13.2" fill="url(#i-wp-g)" stroke="#0d3a52" stroke-width="1.4"/>
    <text x="16" y="22.4" text-anchor="middle" font-family="Georgia, 'Times New Roman', serif" font-weight="700" font-size="18.4" fill="#fff">W</text>
  `),

  S('symfony', `
    <circle cx="16" cy="16" r="13.4" fill="#141414" stroke="#000" stroke-width="1.2"/>
    <text x="16" y="21.2" text-anchor="middle" font-family="Georgia, 'Times New Roman', serif" font-style="italic" font-weight="700" font-size="14.4" fill="#fff">sf</text>
  `),

  S('nextjs', `
    <circle cx="16" cy="16" r="13.4" fill="#0b0b0b" stroke="#000" stroke-width="1.2"/>
    <path d="M11.4 21.6 V10.2 l9.2 12.4" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M19.6 10.4 V17" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round"/>
  `),

  S('vue', `
    <path d="M2.4 6.4 H8.8 L16 19.2 L23.2 6.4 H29.6 L16 30.2 Z" fill="#41b883"/>
    <path d="M8.8 6.4 H13.4 L16 11 L18.6 6.4 H23.2 L16 19.2 Z" fill="#35495e"/>
  `),

  S('react', `
    <defs><linearGradient id="i-react-g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7fe3f7"/><stop offset="1" stop-color="#18a0c4"/></linearGradient></defs>
    <g fill="none" stroke="url(#i-react-g)" stroke-width="2">
      <ellipse cx="16" cy="16" rx="13" ry="5.2"/>
      <ellipse cx="16" cy="16" rx="13" ry="5.2" transform="rotate(60 16 16)"/>
      <ellipse cx="16" cy="16" rx="13" ry="5.2" transform="rotate(120 16 16)"/>
    </g>
    <circle cx="16" cy="16" r="2.8" fill="#2bb7da"/>
  `),

  S('django', `
    <defs><linearGradient id="i-dj-g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2f6b53"/><stop offset="1" stop-color="#0c3526"/></linearGradient></defs>
    <rect x="3" y="3" width="26" height="26" rx="4.4" fill="url(#i-dj-g)" stroke="#092a1e" stroke-width="1.2"/>
    <text x="16" y="21.4" text-anchor="middle" font-family="Segoe UI, Arial" font-weight="800" font-size="13.6" fill="#fff">dj</text>
  `),

  S('flask', `
    <path d="M13.4 3.4 h5.2 v1.8 h-1.4 v6.6 l8.2 12.4 c1.4 2.2 .2 4.8 -2.4 4.8 H9 c-2.6 0 -3.8 -2.6 -2.4 -4.8 l8.2 -12.4 V5.2 h-1.4 z" fill="#f4f6f8" stroke="#1b1b1b" stroke-width="1.7" stroke-linejoin="round"/>
    <path d="M10.8 18.6 h10.4 l4.2 6.4 c.6 1 .1 2 -1.2 2 H7.8 c-1.3 0 -1.8 -1 -1.2 -2 z" fill="#1d1d1d"/>
    <path d="M13 4.2 h6" stroke="#1b1b1b" stroke-width="1.7" stroke-linecap="round"/>
  `),

  S('codeigniter', `
    <defs><linearGradient id="i-ci-g" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#e2461d"/><stop offset=".6" stop-color="#f47a2a"/><stop offset="1" stop-color="#ffb347"/></linearGradient></defs>
    <path d="M17.2 2.4 c1.2 5.4 -1.6 7.8 -4 10.6 -2.2 2.6 -4.4 5.2 -4.4 9 0 4.6 3.4 7.8 8 7.8 4.8 0 8.6 -3.2 8.6 -8.2 0 -3.4 -1.6 -5.8 -3.4 -8 -1.4 1 -2.6 1.2 -3.4 .8 1.6 -3.6 1 -8.2 -1.4 -12 z" fill="url(#i-ci-g)" stroke="#a12e0c" stroke-width="1.2" stroke-linejoin="round"/>
    <path d="M16.4 16 c-.8 2 1.2 2.6 .4 4.6 -.6 1.6 -2.4 1.8 -3.2 1.4" fill="none" stroke="#ffe0b8" stroke-width="1.4" stroke-linecap="round" opacity=".75"/>
  `),

  S('custom', `
    <defs><linearGradient id="i-cust-f" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffe9a6"/><stop offset="1" stop-color="#dfa83a"/></linearGradient></defs>
    <path d="M3 8.2 a2 2 0 0 1 2 -2 h7.4 l2.8 3 H27 a2 2 0 0 1 2 2 V24 a2 2 0 0 1 -2 2 H5 a2 2 0 0 1 -2 -2 Z" fill="url(#i-cust-f)" stroke="#8c6115" stroke-width="1.2"/>
    <path d="M16 13 v7 M12.5 16.5 h7" stroke="#2f7a24" stroke-width="2.8" stroke-linecap="round"/>
  `),

  /* -------------------------------------------------------- dev tools */
  S('docker', `
    <defs><linearGradient id="i-dock-b" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#6db9f2"/><stop offset=".5" stop-color="#2c7fd8"/><stop offset="1" stop-color="#1355a6"/></linearGradient></defs>
    <g fill="url(#i-dock-b)" stroke="#0f3f80" stroke-width=".8">
      <rect x="6" y="13" width="4.4" height="4.2"/><rect x="11" y="13" width="4.4" height="4.2"/><rect x="16" y="13" width="4.4" height="4.2"/><rect x="21" y="13" width="4.4" height="4.2"/>
      <rect x="11" y="8.2" width="4.4" height="4.2"/><rect x="16" y="8.2" width="4.4" height="4.2"/><rect x="21" y="8.2" width="4.4" height="4.2"/>
      <rect x="16" y="3.4" width="4.4" height="4.2"/>
    </g>
    <path d="M3.4 19.6 c3.4 1.4 6.6 .6 9 .4 3.4 -.2 6.6 1.4 10.2 .6 2.4 -.5 4.2 -2 4.6 -4.2 -2.6 1.2 -4.4 .6 -5.6 .2 -1.4 2.2 -5 2.6 -7.8 2 -2.4 -.4 -4.4 1 -7 1 z" fill="#2c7fd8" stroke="#0f3f80" stroke-width="1" stroke-linejoin="round"/>
    <circle cx="24.4" cy="12.6" r="1" fill="#0d3a76"/>
  `),

  S('composer', `
    <defs><linearGradient id="i-comp-s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#d3dae3"/></linearGradient></defs>
    <circle cx="16" cy="16" r="13.2" fill="url(#i-comp-s)" stroke="#7a8697" stroke-width="1.4"/>
    <path d="M25.6 12.2 c-2.2 .8 -3.4 2.4 -3.8 4.6 -.4 2.4 -1.8 4.6 -4.4 5.6" fill="none" stroke="#3d4858" stroke-width="2" stroke-linecap="round"/>
    <rect x="21" y="7.4" width="7.6" height="3" rx="1.4" transform="rotate(38 24.8 8.9)" fill="#e7a52c" stroke="#8f5d08" stroke-width=".8"/>
    <circle cx="13.4" cy="12.2" r="4.6" fill="#f0cfa4" stroke="#8a6a3c" stroke-width="1"/>
    <path d="M8.8 10.8 c.8 -3.6 3.4 -5 6.4 -4.4 2 .4 3.4 1.6 3.8 3.4 -1.6 -1 -3.4 -1.4 -5.6 -.8 -1.8 .4 -3.2 1 -4.6 1.8 z" fill="#6b4425"/>
    <circle cx="12" cy="12.2" r=".7" fill="#2a1d10"/><circle cx="15" cy="12.2" r=".7" fill="#2a1d10"/>
    <path d="M12.4 24.2 h4.4 l-2.2 -3.8 z" fill="#1d1d1d"/>
  `),

  S('vscode', `
    <defs><linearGradient id="i-vsc-a" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#59b8f5"/><stop offset="1" stop-color="#1668c4"/></linearGradient>
    <linearGradient id="i-vsc-b" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#3c9ae8"/><stop offset="1" stop-color="#0f4e9e"/></linearGradient></defs>
    <path d="M23.6 4 L12.2 16 23.6 28 29 25.2 V6.8 Z" fill="url(#i-vsc-a)" stroke="#0b3f85" stroke-width="1"/>
    <path d="M23.6 4 L6.4 14.4 3 12.4 v7.2 l3.4 -2 L23.6 28" fill="url(#i-vsc-b)" stroke="#0b3f85" stroke-width="1" stroke-linejoin="round"/>
    <path d="M12.2 16 L23.6 4 v24 Z" fill="#0e4a96" opacity=".55"/>
  `),

  S('postman', `
    <defs><radialGradient id="i-pm-g" cx=".36" cy=".3" r=".82"><stop offset="0" stop-color="#ffc178"/><stop offset=".5" stop-color="#f57f20"/><stop offset="1" stop-color="#c24f0a"/></radialGradient></defs>
    <circle cx="16" cy="16" r="13.2" fill="url(#i-pm-g)" stroke="#8f3a06" stroke-width="1.3"/>
    <path d="M9.4 20.6 c1.8 -3.4 4 -6 7.4 -8" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round"/>
    <ellipse cx="19.4" cy="10.6" rx="3.4" ry="4.4" transform="rotate(36 19.4 10.6)" fill="#fff" stroke="#b4500c" stroke-width=".8"/>
    <path d="M11 21.6 l-2 2.6" stroke="#fff" stroke-width="2" stroke-linecap="round"/>
  `),

  S('phpmyadmin', `
    <defs><linearGradient id="i-pma-s" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffe9a1"/><stop offset="1" stop-color="#e6a520"/></linearGradient>
    <linearGradient id="i-pma-h" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffb84d"/><stop offset="1" stop-color="#c46f0d"/></linearGradient></defs>
    <path d="M16 3 L16 21 H7 Z" fill="url(#i-pma-s)" stroke="#8f6a0d" stroke-width="1"/>
    <path d="M18.6 6.4 L18.6 21 H27.4 Z" fill="#fff6d8" stroke="#8f6a0d" stroke-width="1"/>
    <path d="M4 21.2 h24 l-3.6 7.2 H8 Z" fill="url(#i-pma-h)" stroke="#7c4a06" stroke-width="1.2" stroke-linejoin="round"/>
    <path d="M6 24.2 h20" stroke="#ffe3a8" stroke-width="1.2" opacity=".7"/>
  `),

  S('mongodb', `
    <defs><linearGradient id="i-mongo-g" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#1f6b2c"/><stop offset=".6" stop-color="#4fb54a"/><stop offset="1" stop-color="#a8e36b"/></linearGradient></defs>
    <path d="M16 2.4 c4.6 5.4 7.2 10.6 7.2 16 0 4.6 -2.8 8.4 -6.4 10.6 l-.8 2.6 -.8 -2.6 c-3.6 -2.2 -6.4 -6 -6.4 -10.6 0 -5.4 2.6 -10.6 7.2 -16 z" fill="url(#i-mongo-g)" stroke="#134a1b" stroke-width="1.2" stroke-linejoin="round"/>
    <path d="M16 4 V28.6" stroke="#0f3d15" stroke-width="1.2" opacity=".65"/>
    <path d="M16 7.6 c2.2 3.6 3.2 6.8 3.2 10.4" stroke="#d9ffc2" stroke-width="1.1" fill="none" opacity=".65" stroke-linecap="round"/>
  `),

  S('postgresql', `
    <defs><linearGradient id="i-pg-g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8fc0f0"/><stop offset=".55" stop-color="#3d74b8"/><stop offset="1" stop-color="#1c3f7c"/></linearGradient></defs>
    <path d="M16 3.2 c-6.4 0 -10.4 3.6 -10.4 9.4 0 3.8 1.6 6.6 3.4 9.6 1.4 2.4 2.6 5.6 4.6 5.6 1.8 0 1.6 -3.4 2 -5.4 .3 -1.2 .2 -2.2 2.2 -2.2 2 0 2.8 1.2 5.2 .6 2.6 -.8 4 -3.4 4.4 -6.8 .4 -4.8 .2 -11.6 -5.6 -11.6 -2.4 0 -4 0 -5.8 .8 z" fill="url(#i-pg-g)" stroke="#12335f" stroke-width="1.3" stroke-linejoin="round"/>
    <circle cx="11.8" cy="12.4" r="1.4" fill="#fff"/><circle cx="19.8" cy="12.4" r="1.4" fill="#fff"/>
    <circle cx="12.2" cy="12.6" r=".7" fill="#12335f"/><circle cx="20.2" cy="12.6" r=".7" fill="#12335f"/>
    <path d="M14 19.4 c.8 1 2.6 1 3.6 .2 M13 23 c1 1.4 2.6 2 4.4 1.8" fill="none" stroke="#12335f" stroke-width="1.3" stroke-linecap="round"/>
  `),

  S('apache-feather', `
    <defs><linearGradient id="i-apf-g" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#c2281e"/><stop offset=".5" stop-color="#f0552b"/><stop offset="1" stop-color="#ffb347"/></linearGradient></defs>
    <path d="M27.6 3.4 c-10.4 1.4 -17.4 7.4 -20.4 15.6 -1 2.8 -1.6 5.6 -1.6 8 2.4 -4.6 5.4 -8 9 -10.4 -2.8 3 -5 6.4 -6.2 10.2 5.6 -1.4 11 -4.6 14.6 -9.4 3 -4 4.4 -8.6 4.6 -14 z" fill="url(#i-apf-g)" stroke="#8f1c10" stroke-width="1.1" stroke-linejoin="round"/>
    <path d="M24.6 6.4 c-4.6 3.4 -8.6 8 -11.4 13.2" fill="none" stroke="#ffe0b8" stroke-width="1.1" opacity=".65" stroke-linecap="round"/>
  `),

  /* -------------------------------------------------------- quick actions */
  S('play', `
    <defs><linearGradient id="i-play-g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#a9f56f"/><stop offset=".5" stop-color="#35b636"/><stop offset="1" stop-color="#14761c"/></linearGradient></defs>
    <path d="M8.2 3.6 L27.8 16 L8.2 28.4 Z" fill="url(#i-play-g)" stroke="#0f5c15" stroke-width="1.6" stroke-linejoin="round"/>
    <path d="M10.6 7.4 L22 15.4" stroke="#d9ffc4" stroke-width="1.6" opacity=".7" stroke-linecap="round"/>
  `),

  S('stop', `
    <defs><linearGradient id="i-stop-g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ff8d82"/><stop offset=".55" stop-color="#e02a2a"/><stop offset="1" stop-color="#9a1010"/></linearGradient></defs>
    <rect x="5" y="5" width="22" height="22" rx="3.4" fill="url(#i-stop-g)" stroke="#7c0d0d" stroke-width="1.6"/>
    <rect x="8" y="7.6" width="16" height="3.4" rx="1.6" fill="#ffffff" opacity=".28"/>
  `),

  S('restart', `
    <defs><linearGradient id="i-rs-g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#8fcbff"/><stop offset=".5" stop-color="#2d7fe0"/><stop offset="1" stop-color="#15479a"/></linearGradient></defs>
    <path d="M25.4 16 a9.4 9.4 0 1 1 -2.9 -6.8" fill="none" stroke="url(#i-rs-g)" stroke-width="4.6" stroke-linecap="round"/>
    <path d="M25.6 3.6 L26.8 11.4 L19.2 10.4 Z" fill="#2d7fe0" stroke="#15479a" stroke-width="1.2" stroke-linejoin="round"/>
  `),

  /* --------------------------------------------------------------- misc */
  S('check', `
    <defs><radialGradient id="i-chk-g" cx=".36" cy=".3" r=".8"><stop offset="0" stop-color="#a4f07d"/><stop offset=".5" stop-color="#39b53c"/><stop offset="1" stop-color="#17781f"/></radialGradient></defs>
    <circle cx="16" cy="16" r="13" fill="url(#i-chk-g)" stroke="#0f5a16" stroke-width="1.5"/>
    <path d="M9.4 16.4 l4.6 4.6 8.8 -9.4" fill="none" stroke="#fff" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/>
  `),

  S('check-gray', `
    <defs><radialGradient id="i-chkg-g" cx=".36" cy=".3" r=".8"><stop offset="0" stop-color="#eef0f3"/><stop offset=".55" stop-color="#a9b1bc"/><stop offset="1" stop-color="#6a7481"/></radialGradient></defs>
    <circle cx="16" cy="16" r="13" fill="url(#i-chkg-g)" stroke="#545e6b" stroke-width="1.5"/>
    <path d="M9.4 16.4 l4.6 4.6 8.8 -9.4" fill="none" stroke="#fff" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/>
  `),

  S('warn', `
    <defs><linearGradient id="i-warn-g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffe07a"/><stop offset="1" stop-color="#efa20e"/></linearGradient></defs>
    <path d="M16 3.4 L30 27 H2 Z" fill="url(#i-warn-g)" stroke="#8f5a05" stroke-width="1.5" stroke-linejoin="round"/>
    <rect x="14.4" y="11.4" width="3.2" height="8.6" rx="1.4" fill="#3a2600"/>
    <circle cx="16" cy="23.2" r="1.9" fill="#3a2600"/>
  `),

  S('error', `
    <defs><radialGradient id="i-err-g" cx=".36" cy=".3" r=".8"><stop offset="0" stop-color="#ff9a90"/><stop offset=".5" stop-color="#e0342a"/><stop offset="1" stop-color="#8f0f0a"/></radialGradient></defs>
    <circle cx="16" cy="16" r="13.2" fill="url(#i-err-g)" stroke="#6f0b07" stroke-width="1.4"/>
    <path d="M10.4 10.4 L21.6 21.6 M21.6 10.4 L10.4 21.6" stroke="#fff" stroke-width="3.4" stroke-linecap="round"/>
  `),

  S('update', `
    <defs><linearGradient id="i-upd-g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8fcbff"/><stop offset=".5" stop-color="#2d7fe0"/><stop offset="1" stop-color="#15479a"/></linearGradient></defs>
    <path d="M16 3.4 V19" fill="none" stroke="url(#i-upd-g)" stroke-width="4" stroke-linecap="round"/>
    <path d="M8.4 13.2 L16 21.4 L23.6 13.2 Z" fill="#2d7fe0" stroke="#15479a" stroke-width="1.2" stroke-linejoin="round"/>
    <path d="M4 24.6 h24" stroke="#2d7fe0" stroke-width="3.4" stroke-linecap="round"/>
  `),

  S('link', `
    <g fill="none" stroke="#2a6fc4" stroke-width="2.6" stroke-linecap="round"><path d="M13.4 18.6 a5 5 0 0 0 7.1 0 l4 -4 a5 5 0 0 0 -7.1 -7.1 l-1.6 1.6"/><path d="M18.6 13.4 a5 5 0 0 0 -7.1 0 l-4 4 a5 5 0 0 0 7.1 7.1 l1.6 -1.6"/></g>
  `),

  S('folder', `
    <defs><linearGradient id="i-fold-g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffe9a6"/><stop offset="1" stop-color="#dfa83a"/></linearGradient></defs>
    <path d="M3 8.2 a2 2 0 0 1 2 -2 h7.4 l2.8 3 H27 a2 2 0 0 1 2 2 V24 a2 2 0 0 1 -2 2 H5 a2 2 0 0 1 -2 -2 Z" fill="url(#i-fold-g)" stroke="#8c6115" stroke-width="1.2"/>
  `),

  S('refresh', `
    <g fill="none" stroke="#2a6fc4" stroke-width="2.8" stroke-linecap="round"><path d="M25 16 a9 9 0 1 1 -2.6 -6.4"/></g>
    <path d="M25.4 4.6 L25.8 11.6 L19 10.6 Z" fill="#2a6fc4"/>
  `),

  S('settings', ` <use href="#i-gear"/> `),
  S('layers', `
    <g stroke="#1c4f9e" stroke-width="1.2" stroke-linejoin="round">
      <path d="M16 3.4 L29 10 16 16.6 3 10 Z" fill="#7fb6f2"/>
      <path d="M3 15 L16 21.6 29 15" fill="none" stroke-width="2.6"/>
      <path d="M3 20 L16 26.6 29 20" fill="none" stroke-width="2.6"/>
    </g>
  `),

  /* --------------------------------------------- window control glyphs */
  S('w-min', `<rect x="3" y="9.4" width="10" height="2.6" fill="#101010"/><rect x="3" y="12" width="10" height=".9" fill="#8b8b8b"/>`, '0 0 16 16'),
  S('w-max', `<path d="M3 3 h10 v10 H3 Z M4.6 4.6 v6.8 h6.8 V4.6 Z" fill="#101010" fill-rule="evenodd"/><rect x="3" y="3" width="10" height="1.6" fill="#101010"/>`, '0 0 16 16'),
  S('w-close', `<path d="M3.4 3.4 L12.6 12.6 M12.6 3.4 L3.4 12.6" stroke="#0d0d0d" stroke-width="2.4" stroke-linecap="round"/>`, '0 0 16 16'),
  S('w-close-sm', `<path d="M3 3 L13 13 M13 3 L3 13" stroke="#0d0d0d" stroke-width="2.4" stroke-linecap="round"/>`, '0 0 16 16'),
  S('chev', `<path d="M9 5 L17 16 L9 27" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/>`),
  S('chev-d', `<path d="M5 9 L16 17 L27 9" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/>`),
  S('chev-u', `<path d="M5 23 L16 13 L27 23" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/>`),
  S('power', `
    <g fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"><path d="M16 3.6 V15"/><path d="M8.4 8.2 a11 11 0 1 0 15.2 0"/></g>
  `),
  S('mail', `<rect x="4" y="8" width="24" height="17" rx="2" fill="#3b78c9"/><path d="M5 10 L16 19 L27 10" fill="none" stroke="#fff" stroke-width="2" stroke-linejoin="round"/><path d="M5 24 L12.5 17 M27 24 L19.5 17" stroke="#1c4c9e" stroke-width="1.6"/>`),
  S('bell', `
    <defs><linearGradient id="i-bell-g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff4b8"/><stop offset=".45" stop-color="#ffce33"/><stop offset="1" stop-color="#cf8300"/></linearGradient></defs>
    <path d="M16 3.8 C10.8 3.8 8.1 7.7 8.1 12.4 v5.2 c0 2.4 -1.5 4.1 -3.3 5.3 v1.6 h22.4 v-1.6 c-1.8 -1.2 -3.3 -2.9 -3.3 -5.3 v-5.2 C23.9 7.7 21.2 3.8 16 3.8 Z" fill="url(#i-bell-g)" stroke="#885500" stroke-width="1.5" stroke-linejoin="round"/>
    <ellipse cx="12.5" cy="11" rx="2.1" ry="4.2" fill="#ffffff" opacity=".5" transform="rotate(16 12.5 11)"/>
    <circle cx="16" cy="27.2" r="2.5" fill="#885500"/>
  `),
  S('x-mark', `<path d="M7 7 L25 25 M25 7 L7 25" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round"/>`),
  S('plus', `
    <defs><radialGradient id="i-plus-g" cx=".36" cy=".3" r=".8"><stop offset="0" stop-color="#a8f083"/><stop offset=".5" stop-color="#3bb43e"/><stop offset="1" stop-color="#187a20"/></radialGradient></defs>
    <circle cx="16" cy="16" r="13" fill="url(#i-plus-g)" stroke="#0f5a16" stroke-width="1.5"/>
    <path d="M16 8.6 V23.4 M8.6 16 H23.4" fill="none" stroke="#fff" stroke-width="3.6" stroke-linecap="round"/>
  `),
  S('trash', `
    <path d="M9 10.4 h14 l-1.3 15.2 a2 2 0 0 1 -2 1.8 H12.3 a2 2 0 0 1 -2 -1.8 Z" fill="#e9edf2" stroke="#5e6a79" stroke-width="1.6" stroke-linejoin="round"/>
    <path d="M6.4 9.2 h19.2 M12.2 9 V6.2 a1.6 1.6 0 0 1 1.6 -1.6 h4.4 a1.6 1.6 0 0 1 1.6 1.6 V9" fill="none" stroke="#5e6a79" stroke-width="2.2" stroke-linecap="round"/>
    <path d="M13.4 14 V23 M18.6 14 V23" stroke="#8a95a3" stroke-width="1.8" stroke-linecap="round"/>
  `),
  S('edit', `
    <path d="M6.2 25.8 l1.3 -5.6 L20.2 7.5 l4.3 4.3 L11.8 24.5 Z" fill="#ffd45c" stroke="#8a5a08" stroke-width="1.5" stroke-linejoin="round"/>
    <path d="M20.2 7.5 l2.4 -2.4 a1.8 1.8 0 0 1 2.5 0 l1.8 1.8 a1.8 1.8 0 0 1 0 2.5 l-2.4 2.4 Z" fill="#f08a5a" stroke="#8a3a12" stroke-width="1.4" stroke-linejoin="round"/>
  `),
  S('download', `
    <defs><linearGradient id="i-dl-g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8fcbff"/><stop offset="1" stop-color="#1958b3"/></linearGradient></defs>
    <path d="M16 4 V19.4" fill="none" stroke="url(#i-dl-g)" stroke-width="3.6" stroke-linecap="round"/>
    <path d="M9.4 14 L16 21.2 L22.6 14 Z" fill="#2d7fe0" stroke="#15479a" stroke-width="1.2" stroke-linejoin="round"/>
    <path d="M5.4 22.6 V26 a1.6 1.6 0 0 0 1.6 1.6 h18 a1.6 1.6 0 0 0 1.6 -1.6 v-3.4" fill="none" stroke="#4c5a6c" stroke-width="2.4" stroke-linecap="round"/>
  `),
  S('upload', `
    <defs><linearGradient id="i-up-g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#9be7a0"/><stop offset="1" stop-color="#1f8f4a"/></linearGradient></defs>
    <path d="M16 22 V7.6" fill="none" stroke="url(#i-up-g)" stroke-width="3.6" stroke-linecap="round"/>
    <path d="M9.4 12.6 L16 5.4 L22.6 12.6 Z" fill="#2fa85c" stroke="#156b36" stroke-width="1.2" stroke-linejoin="round"/>
    <path d="M5.4 22.6 V26 a1.6 1.6 0 0 0 1.6 1.6 h18 a1.6 1.6 0 0 0 1.6 -1.6 v-3.4" fill="none" stroke="#4c5a6c" stroke-width="2.4" stroke-linecap="round"/>
  `),
  S('key', `
    <defs><linearGradient id="i-key-g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffe694"/><stop offset="1" stop-color="#d99a16"/></linearGradient></defs>
    <circle cx="10.6" cy="21.4" r="5.6" fill="url(#i-key-g)" stroke="#7d5608" stroke-width="1.5"/>
    <circle cx="10.6" cy="21.4" r="2" fill="#fff6d6" stroke="#7d5608" stroke-width="1"/>
    <path d="M14.6 17.4 L26.4 5.6 M22 10 l3.2 3.2 M25 7 l2.6 2.6" fill="none" stroke="#c98a10" stroke-width="3" stroke-linecap="round"/>
  `),
  S('lock', `
    <path d="M9.4 14.6 h13.2 a1.6 1.6 0 0 1 1.6 1.6 v9.6 a1.6 1.6 0 0 1 -1.6 1.6 H9.4 a1.6 1.6 0 0 1 -1.6 -1.6 v-9.6 a1.6 1.6 0 0 1 1.6 -1.6 Z" fill="#d7dde5" stroke="#4f5b6a" stroke-width="1.6"/>
    <path d="M11.2 14.4 v-3.6 a4.8 4.8 0 0 1 9.6 0 v3.6" fill="none" stroke="#5b6776" stroke-width="2.6" stroke-linecap="round"/>
    <circle cx="16" cy="20.4" r="2" fill="#38455a"/><path d="M16 21.4 V24" stroke="#38455a" stroke-width="1.8" stroke-linecap="round"/>
  `),
  S('save', `
    <path d="M5.4 5.4 h17.4 l3.8 3.8 v17.4 a1.2 1.2 0 0 1 -1.2 1.2 H6.6 a1.2 1.2 0 0 1 -1.2 -1.2 Z" fill="#3f7fd0" stroke="#153f80" stroke-width="1.5" stroke-linejoin="round"/>
    <rect x="9.4" y="5.6" width="11" height="7.6" fill="#e9eef5" stroke="#153f80" stroke-width="1.1"/>
    <rect x="9.6" y="17.4" width="12.8" height="9.6" fill="#f3f6fa" stroke="#153f80" stroke-width="1.1"/>
  `),
  S('copy', `
    <rect x="5.4" y="5.4" width="15.4" height="18.4" rx="1.8" fill="#f3f5f8" stroke="#4f5c6d" stroke-width="1.6"/>
    <path d="M9 9.8 h8 M9 13.4 h8 M9 17 h5.4" stroke="#74808f" stroke-width="1.5" stroke-linecap="round"/>
    <path d="M23 9.8 h1.8 a1.8 1.8 0 0 1 1.8 1.8 v13.2 a1.8 1.8 0 0 1 -1.8 1.8 H13.6 a1.8 1.8 0 0 1 -1.8 -1.8 v-1.4" fill="#dfe5ec" stroke="#4f5c6d" stroke-width="1.6"/>
  `),
].join('\n')}
</svg>
`

const cache = new Map()

/** icon('home') or icon('home', 'ico lg') -> svg markup using the sprite. */
export function icon (name, cls = '') {
  const key = name + '|' + cls
  if (!cache.has(key)) {
    cache.set(key, `<svg class="ico${cls ? ' ' + cls : ''}" aria-hidden="true"><use href="#i-${name}"></use></svg>`)
  }
  return cache.get(key)
}

export function mountSprite () {
  if (document.getElementById('ls7-sprite')) return
  const holder = document.createElement('div')
  holder.id = 'ls7-sprite'
  holder.innerHTML = SPRITE
  document.body.prepend(holder)
}
