'use strict'
;(() => {
  const host = $('cover-studio')
  const workspace = $('workspace')
  const toggleBtn = $('cover-studio-toggle')
  if (!host || !workspace) return

  const REF_SHORT = 1200
  const PRESET_STORAGE_KEY = 'moyeCoverPresetsV1'

  /* ---------- Curated Cover Aspect Ratios ---------- */
  const ASPECT_RATIOS = [
    { id: '2:3', label: '2:3 标准 EPUB', sizes: { standard: [1200, 1800], hd: [1600, 2400], uhd: [2000, 3000] } },
    { id: '5:8', label: '5:8 Kindle / 豆瓣', sizes: { standard: [1200, 1920], hd: [1600, 2560], uhd: [2000, 3200] } },
    { id: '3:4', label: '3:4 精装画册', sizes: { standard: [1200, 1600], hd: [1500, 2000], uhd: [1800, 2400] } },
    { id: '7:10', label: '7:10 16开出版', sizes: { standard: [1260, 1800], hd: [1680, 2400], uhd: [2100, 3000] } },
    { id: '9:16', label: '9:16 手机竖屏', sizes: { standard: [1080, 1920], hd: [1440, 2560], uhd: [1800, 3200] } },
    { id: '1:1', label: '1:1 方形诗集', sizes: { standard: [1200, 1200], hd: [1600, 1600], uhd: [2000, 2000] } },
    { id: '4:3', label: '4:3 横版绘本', sizes: { standard: [1600, 1200], hd: [2000, 1500], uhd: [2400, 1800] } },
    { id: 'custom', label: '自定义像素…', sizes: null },
  ]

  function gcd(a, b) {
    let x = Math.abs(Math.round(a)) || 1
    let y = Math.abs(Math.round(b)) || 1
    while (y) {
      const t = x % y
      x = y
      y = t
    }
    return x
  }

  function formatRatioTag(w, h, ratioId) {
    if (ratioId && ratioId !== 'custom') return `${ratioId} · ${w}×${h}`
    const g = gcd(w, h)
    const rw = Math.round(w / g)
    const rh = Math.round(h / g)
    const ratioStr = rw <= 24 && rh <= 24 ? `${rw}:${rh}` : `1:${(h / Math.max(1, w)).toFixed(2)}`
    return `${ratioStr} · ${w}×${h}`
  }

  /* ---------- Curated Editorial Fonts ---------- */
  const FONTS = [
    {
      id: 'songti',
      name: '雅宋 · 现代出版衬线',
      family: '"Songti SC", "STSong", "Noto Serif CJK SC", "Source Han Serif SC", "SimSun", Georgia, serif',
    },
    {
      id: 'kaiti',
      name: '楷韵 · 东方古典手书',
      family: '"Kaiti SC", "STKaiti", "KaiTi", "BiauKai", "Songti SC", serif',
    },
    {
      id: 'fangsong',
      name: '仿宋 · 民国书卷铅字',
      family: '"STFangsong", "FangSong", "Songti SC", serif',
    },
    {
      id: 'pingfang',
      name: '极简黑 · 瑞士现代无衬线',
      family: '"PingFang SC", "Helvetica Neue", "Microsoft YaHei", sans-serif',
    },
    {
      id: 'hiragino',
      name: '冬青黑 · 日系精装黑体',
      family: '"Hiragino Sans GB", "Heiti SC", "PingFang SC", sans-serif',
    },
    {
      id: 'yuanti',
      name: '圆润体 · 轻文学现代',
      family: '"Yuanti SC", "STYuanti-SC-Regular", "PingFang SC", sans-serif',
    },
    {
      id: 'didot',
      name: '时尚高对比 · Didot + 雅宋',
      family: '"Didot", "Bodoni 72", "Baskerville", "Songti SC", serif',
    },
    {
      id: 'futura',
      name: '企鹅几何 · Futura + 极简黑',
      family: '"Futura", "Avenir Next", "Helvetica Neue", "PingFang SC", sans-serif',
    },
    {
      id: 'baskerville',
      name: '典藏人文 · Baskerville + 雅宋',
      family: '"Baskerville", "Georgia", "Songti SC", serif',
    },
    {
      id: 'mono',
      name: '先锋等宽 · 科幻独立出版',
      family: '"JetBrains Mono", "SF Mono", Menlo, Consolas, "PingFang SC", monospace',
    },
  ]

  const customFonts = []

  /* ---------- 12 Publication-Grade Color Palettes ---------- */
  const PALETTES = [
    { id: 'xuan', name: '宣纸墨韵', bg: '#F4EFE4', bg2: '#E7DEC8', accent: '#B43326', text: '#1F1D1A', subtext: '#6A6256', bandBg: '#1F1D1A', bandText: '#F4EFE4' },
    { id: 'swiss', name: '素雪清简', bg: '#FAFBFD', bg2: '#EAEFF6', accent: '#2463EB', text: '#181A1F', subtext: '#5D6472', bandBg: '#181A1F', bandText: '#FAFBFD' },
    { id: 'penguin', name: '企鹅橘白', bg: '#E66828', bg2: '#C94E14', accent: '#1B1917', text: '#1B1917', subtext: '#58524C', bandBg: '#FAF6EE', bandText: '#1B1917' },
    { id: 'obsidian', name: '松烟鎏金', bg: '#15171B', bg2: '#232730', accent: '#C8A461', text: '#F4EFE6', subtext: '#A59E92', bandBg: '#C8A461', bandText: '#15171B' },
    { id: 'indigo', name: '青黛深海', bg: '#162838', bg2: '#0D1924', accent: '#D96B52', text: '#F2F5F8', subtext: '#9AB0C4', bandBg: '#F2F5F8', bandText: '#162838' },
    { id: 'celadon', name: '竹青茶白', bg: '#E5ECE5', bg2: '#CFDCD0', accent: '#B45A3C', text: '#1B2E24', subtext: '#536A5D', bandBg: '#1B2E24', bandText: '#E5ECE5' },
    { id: 'burgundy', name: '绛红典藏', bg: '#571D24', bg2: '#371016', accent: '#DFBD7E', text: '#FAF2E4', subtext: '#D3B6AE', bandBg: '#FAF2E4', bandText: '#571D24' },
    { id: 'plum', name: '烟紫暮色', bg: '#251E30', bg2: '#15111D', accent: '#DA969E', text: '#F5EFFA', subtext: '#ABA0B8', bandBg: '#F5EFFA', bandText: '#251E30' },
    { id: 'terracotta', name: '陶土大地', bg: '#C66647', bg2: '#9E472D', accent: '#FBF5EC', text: '#FBF5EC', subtext: '#F2D8CB', bandBg: '#FBF5EC', bandText: '#2C1E18' },
    { id: 'nordic', name: '雾蓝诗集', bg: '#DAE4EC', bg2: '#C3D3E0', accent: '#C07A2B', text: '#1B2733', subtext: '#55687A', bandBg: '#1B2733', bandText: '#F2F6FA' },
    { id: 'forest', name: '墨绿精装', bg: '#183027', bg2: '#0F201A', accent: '#C9A45A', text: '#F2ECE0', subtext: '#9AB0A4', bandBg: '#F2ECE0', bandText: '#183027' },
    { id: 'carbon', name: '极黑先锋', bg: '#0E0F12', bg2: '#1B1D24', accent: '#E53935', text: '#FFFFFF', subtext: '#9DA2AF', bandBg: '#E53935', bandText: '#FFFFFF' },
  ]

  /* ---------- 10 Award-Winning Editorial Layout Templates ---------- */
  const TEMPLATES = [
    {
      id: 'oriental-vertical',
      name: '墨韵竖排',
      desc: '东方留白 · 竖排印章',
      defaults: { palette: 'xuan', titleFont: 'songti', subFont: 'songti', direction: 'vertical', texture: 'xuan', sealEnabled: true, frame: 'none', bandEnabled: false, motif: 'mountain', overlayDir: 'left' },
      svg: '<svg viewBox="0 0 30 44"><rect width="30" height="44" fill="#F4EFE4"/><rect x="20" y="6" width="3.5" height="20" rx="1" fill="#1F1D1A"/><rect x="14.5" y="10" width="2" height="12" rx=".8" fill="#8C8375"/><rect x="20.2" y="29" width="3.2" height="3.2" rx=".6" fill="#B43326"/><path d="M2 37 Q9 31 15 36 T28 34 L28 42 L2 42 Z" fill="#1F1D1A" opacity=".12"/></svg>',
    },
    {
      id: 'swiss-marber',
      name: '瑞士企鹅',
      desc: 'Marber 三分格 · 经典',
      defaults: { palette: 'penguin', titleFont: 'pingfang', subFont: 'futura', direction: 'horizontal', texture: 'grain', sealEnabled: false, frame: 'none', bandEnabled: false, motif: 'rings', overlayDir: 'bottom' },
      svg: '<svg viewBox="0 0 30 44"><rect width="30" height="44" fill="#E66828"/><rect width="30" height="15" fill="#FAF6EE"/><rect x="3" y="4" width="14" height="2.4" rx=".8" fill="#1B1917"/><rect x="3" y="8" width="19" height="1.6" rx=".6" fill="#8A8279"/><line x1="0" y1="15" x2="30" y2="15" stroke="#1B1917" stroke-width="1"/><circle cx="15" cy="29" r="7" fill="none" stroke="#FAF6EE" stroke-width="1.3"/></svg>',
    },
    {
      id: 'gallery-window',
      name: '画廊视窗',
      desc: '宽幅留白 · 精装嵌图',
      defaults: { palette: 'swiss', titleFont: 'didot', subFont: 'pingfang', direction: 'horizontal', texture: 'xuan', sealEnabled: false, frame: 'thin', bandEnabled: false, motif: 'sun', overlayDir: 'none' },
      svg: '<svg viewBox="0 0 30 44"><rect width="30" height="44" fill="#FAFBFD"/><rect x="5" y="5" width="20" height="22" rx="1.5" fill="#DCE5F3" stroke="#2463EB" stroke-width=".6"/><rect x="6" y="31" width="18" height="2.5" rx=".8" fill="#181A1F"/><rect x="10" y="35.5" width="10" height="1.5" rx=".6" fill="#8A92A0"/></svg>',
    },
    {
      id: 'cinema-bleed',
      name: '电影满幅',
      desc: '全出血视觉 · 渐变压暗',
      defaults: { palette: 'obsidian', titleFont: 'songti', subFont: 'pingfang', direction: 'horizontal', texture: 'grain', sealEnabled: false, frame: 'none', bandEnabled: false, motif: 'orbits', overlayDir: 'bottom' },
      svg: '<svg viewBox="0 0 30 44"><defs><linearGradient id="g1" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#354254"/><stop offset="100%" stop-color="#111318"/></linearGradient></defs><rect width="30" height="44" fill="url(#g1)"/><rect x="4" y="29" width="22" height="3" rx="1" fill="#F4EFE6"/><rect x="7" y="34" width="16" height="1.5" rx=".6" fill="#C8A461"/><rect x="10" y="38" width="10" height="1.2" rx=".5" fill="#9AA3B0"/></svg>',
    },
    {
      id: 'editorial-split',
      name: '现代二分',
      desc: '上下拼色 · 都市文学',
      defaults: { palette: 'celadon', titleFont: 'hiragino', subFont: 'pingfang', direction: 'horizontal', texture: 'linen', sealEnabled: false, frame: 'none', bandEnabled: false, motif: 'blocks', overlayDir: 'none' },
      svg: '<svg viewBox="0 0 30 44"><rect width="30" height="44" fill="#E5ECE5"/><rect y="25" width="30" height="19" fill="#1B2E24"/><rect x="4" y="29" width="17" height="2.6" rx=".8" fill="#E5ECE5"/><rect x="4" y="34" width="11" height="1.4" rx=".5" fill="#B45A3C"/><circle cx="15" cy="12.5" r="5.5" fill="#B45A3C" opacity=".8"/></svg>',
    },
    {
      id: 'classic-frame',
      name: '古典双框',
      desc: '典藏精装 · 对称铭文',
      defaults: { palette: 'burgundy', titleFont: 'songti', subFont: 'baskerville', direction: 'horizontal', texture: 'linen', sealEnabled: false, frame: 'double', bandEnabled: false, motif: 'none', overlayDir: 'uniform' },
      svg: '<svg viewBox="0 0 30 44"><rect width="30" height="44" fill="#571D24"/><rect x="3" y="3" width="24" height="38" fill="none" stroke="#DFBD7E" stroke-width=".9"/><rect x="5" y="5" width="20" height="34" fill="none" stroke="#DFBD7E" stroke-width=".4"/><rect x="7" y="15" width="16" height="2.8" rx=".8" fill="#FAF2E4"/><polygon points="15,21 17,23 15,25 13,23" fill="#DFBD7E"/><rect x="10" y="28" width="10" height="1.4" rx=".5" fill="#DFBD7E"/></svg>',
    },
    {
      id: 'poster-typo',
      name: '巨字海报',
      desc: '纯字张力 · 瑞士网格',
      defaults: { palette: 'carbon', titleFont: 'pingfang', subFont: 'mono', direction: 'horizontal', texture: 'grid', sealEnabled: false, frame: 'topbar', bandEnabled: false, motif: 'watermark', overlayDir: 'uniform' },
      svg: '<svg viewBox="0 0 30 44"><rect width="30" height="44" fill="#0E0F12"/><rect width="30" height="3" fill="#E53935"/><rect x="3" y="10" width="24" height="4.5" rx=".8" fill="#FFF"/><rect x="3" y="17" width="18" height="4.5" rx=".8" fill="#FFF"/><line x1="3" y1="26" x2="27" y2="26" stroke="#E53935" stroke-width="1"/><rect x="3" y="37" width="12" height="1.5" rx=".5" fill="#9DA2AF"/></svg>',
    },
    {
      id: 'belly-band',
      name: '精装腰封',
      desc: '实体书衣 · 对比腰封层',
      defaults: { palette: 'nordic', titleFont: 'songti', subFont: 'pingfang', direction: 'vertical', texture: 'xuan', sealEnabled: true, frame: 'spine', bandEnabled: true, motif: 'none', overlayDir: 'none' },
      svg: '<svg viewBox="0 0 30 44"><rect width="30" height="44" fill="#DAE4EC"/><rect x="19" y="5" width="3.2" height="15" rx=".8" fill="#1B2733"/><rect y="28" width="30" height="11" fill="#1B2733"/><rect x="4" y="31" width="15" height="1.8" rx=".5" fill="#F2F6FA"/><rect x="4" y="34.5" width="10" height="1.3" rx=".5" fill="#C07A2B"/></svg>',
    },
    {
      id: 'zine-diagonal',
      name: '独立画册',
      desc: '角标括号 · 先锋非对称',
      defaults: { palette: 'indigo', titleFont: 'hiragino', subFont: 'mono', direction: 'horizontal', texture: 'dots', sealEnabled: false, frame: 'brackets', bandEnabled: false, motif: 'orbits', overlayDir: 'top' },
      svg: '<svg viewBox="0 0 30 44"><rect width="30" height="44" fill="#162838"/><path d="M3 7V3h4M23 3h4v4M3 37v4h4M23 41h4v-4" fill="none" stroke="#D96B52" stroke-width="1"/><rect x="5" y="9" width="15" height="2.8" rx=".8" fill="#F2F5F8"/><rect x="5" y="13.5" width="9" height="1.6" rx=".5" fill="#D96B52"/><rect x="5" y="21" width="20" height="15" rx="1.5" fill="#253E54"/></svg>',
    },
    {
      id: 'letterpress-card',
      name: '书签铭牌',
      desc: '布面精装 · 粘贴题签卡',
      defaults: { palette: 'forest', titleFont: 'kaiti', subFont: 'songti', direction: 'vertical', texture: 'linen', sealEnabled: true, frame: 'spine', bandEnabled: false, motif: 'none', overlayDir: 'uniform' },
      svg: '<svg viewBox="0 0 30 44"><rect width="30" height="44" fill="#183027"/><rect x="7" y="7" width="16" height="24" rx="1" fill="#F2ECE0"/><rect x="8.5" y="8.5" width="13" height="21" fill="none" stroke="#183027" stroke-width=".4"/><rect x="13.5" y="11" width="3" height="12" rx=".7" fill="#183027"/><rect x="13.8" y="25" width="2.4" height="2.4" rx=".4" fill="#B43326"/></svg>',
    },
  ]

  const VERTICAL_ROTATE = new Set('「」『』（）()《》〈〉【】[]{}—–-…~～·'.split(''))
  const VERTICAL_NUDGE = new Set('。、，．,.'.split(''))

  /* ---------- State ---------- */
  function defaultState() {
    const t = book.title && book.title !== '未命名作品' ? book.title : '墨页书稿'
    const a = book.author || '佚名'
    const p = PALETTES[0]
    return {
      template: 'oriental-vertical',
      ratio: '2:3',
      quality: 'standard',
      width: 1200,
      height: 1800,
      title: t,
      subtitle: '一部值得静心品读的文学佳作',
      author: a,
      series: 'MOYE EDITION · 01',
      publisher: '墨页出版 · MOYE PRESS',
      bandText: '精选精装典藏版 · 完整图文修订本',
      bgMode: 'gradient',
      bg: p.bg,
      bg2: p.bg2,
      accent: p.accent,
      text: p.text,
      subtext: p.subtext,
      bandBg: p.bandBg,
      bandTextColor: p.bandText,
      texture: 'xuan',
      textureAlpha: 38,
      titleFont: 'songti',
      subFont: 'songti',
      direction: 'auto',
      align: 'auto',
      titleSize: 112,
      subSize: 30,
      letterSpacing: 10,
      lineHeight: 1.28,
      titleWeight: 700,
      offsetX: 0,
      offsetY: 0,
      textEffect: 'none',
      imagePath: '',
      imageFit: 'auto',
      imgScale: 100,
      imgX: 0,
      imgY: 0,
      imgRadius: 12,
      imgFilter: 'none',
      imgBlur: 0,
      overlayDir: 'auto',
      overlayOpacity: 36,
      sealEnabled: true,
      sealText: (t.replace(/\s+/g, '') || '墨').slice(0, 1),
      sealStyle: 'solid',
      sealColor: '#B43326',
      sealPos: 'auto',
      frame: 'none',
      bandEnabled: false,
      bandStyle: 'solid',
      bandY: 74,
      bandHeight: 17,
      motif: 'mountain',
      mockup3d: true,
    }
  }

  let state = defaultState()
  let activeTab = 'template'
  let openBookId = null
  let lastSyncedBookTitle = ''
  let lastSyncedBookAuthor = ''
  let loadedImg = null
  let loadedImgKey = ''
  let dragDataUrl = ''
  let renderFrame = 0
  let built = false

  const textureCache = new Map()

  function resolveFontFamily(id) {
    const found = [...FONTS, ...customFonts].find((f) => f.id === id)
    return found ? found.family : FONTS[0].family
  }

  function hexToRgba(hex, alpha) {
    const h = String(hex || '#000000').replace('#', '')
    const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h.padEnd(6, '0')
    const r = parseInt(full.slice(0, 2), 16) || 0
    const g = parseInt(full.slice(2, 4), 16) || 0
    const b = parseInt(full.slice(4, 6), 16) || 0
    return `rgba(${r},${g},${b},${Math.max(0, Math.min(1, alpha))})`
  }

  function isDarkColor(hex) {
    const h = String(hex || '#ffffff').replace('#', '')
    const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h.padEnd(6, '0')
    const r = parseInt(full.slice(0, 2), 16) || 0
    const g = parseInt(full.slice(2, 4), 16) || 0
    const b = parseInt(full.slice(4, 6), 16) || 0
    return (0.299 * r + 0.587 * g + 0.114 * b) < 128
  }

  /* ---------- Procedural High-DPI Textures ---------- */
  function getTexturePattern(ctx, kind) {
    if (!kind || kind === 'none') return null
    if (textureCache.has(kind)) return ctx.createPattern(textureCache.get(kind), 'repeat')
    const tile = document.createElement('canvas')
    const tctx = tile.getContext('2d')
    if (kind === 'xuan') {
      tile.width = 240
      tile.height = 240
      const img = tctx.createImageData(240, 240)
      let seed = 1337
      const rand = () => {
        seed = (seed * 16807) % 2147483647
        return (seed - 1) / 2147483646
      }
      for (let i = 0; i < img.data.length; i += 4) {
        const v = rand() > 0.5 ? 255 : 60
        img.data[i] = v
        img.data[i + 1] = v - 6
        img.data[i + 2] = v - 14
        img.data[i + 3] = Math.floor(rand() * 24)
      }
      tctx.putImageData(img, 0, 0)
      // Delicate mulberry fibers
      tctx.lineWidth = 0.8
      for (let i = 0; i < 65; i++) {
        const x = rand() * 240
        const y = rand() * 240
        const len = 8 + rand() * 24
        const ang = rand() * Math.PI * 2
        tctx.strokeStyle = rand() > 0.4 ? 'rgba(90,74,52,0.14)' : 'rgba(255,255,255,0.22)'
        tctx.beginPath()
        tctx.moveTo(x, y)
        tctx.quadraticCurveTo(
          x + Math.cos(ang + 0.4) * len * 0.5,
          y + Math.sin(ang + 0.4) * len * 0.5,
          x + Math.cos(ang) * len,
          y + Math.sin(ang) * len,
        )
        tctx.stroke()
      }
    } else if (kind === 'linen') {
      tile.width = 16
      tile.height = 16
      tctx.fillStyle = 'rgba(255,255,255,0.08)'
      for (let y = 0; y < 16; y += 4) tctx.fillRect(0, y, 16, 1)
      tctx.fillStyle = 'rgba(0,0,0,0.08)'
      for (let y = 2; y < 16; y += 4) tctx.fillRect(0, y, 16, 1)
      tctx.fillStyle = 'rgba(255,255,255,0.06)'
      for (let x = 0; x < 16; x += 4) tctx.fillRect(x, 0, 1, 16)
      tctx.fillStyle = 'rgba(0,0,0,0.07)'
      for (let x = 2; x < 16; x += 4) tctx.fillRect(x, 0, 1, 16)
    } else if (kind === 'grain') {
      tile.width = 160
      tile.height = 160
      const img = tctx.createImageData(160, 160)
      let seed = 9001
      const rand = () => {
        seed = (seed * 48271) % 2147483647
        return (seed - 1) / 2147483646
      }
      for (let i = 0; i < img.data.length; i += 4) {
        const v = rand() > 0.5 ? 255 : 0
        img.data[i] = v
        img.data[i + 1] = v
        img.data[i + 2] = v
        img.data[i + 3] = Math.floor(rand() * 34)
      }
      tctx.putImageData(img, 0, 0)
    } else if (kind === 'grid') {
      tile.width = 60
      tile.height = 60
      tctx.strokeStyle = 'rgba(128,128,128,0.16)'
      tctx.lineWidth = 1
      tctx.beginPath()
      tctx.moveTo(0.5, 0)
      tctx.lineTo(0.5, 60)
      tctx.moveTo(0, 0.5)
      tctx.lineTo(60, 0.5)
      tctx.stroke()
    } else if (kind === 'dots') {
      tile.width = 36
      tile.height = 36
      tctx.fillStyle = 'rgba(128,128,128,0.22)'
      tctx.beginPath()
      tctx.arc(18, 18, 1.8, 0, Math.PI * 2)
      tctx.fill()
    }
    textureCache.set(kind, tile)
    return ctx.createPattern(tile, 'repeat')
  }

  /* ---------- Image Loader ---------- */
  function loadCoverImage(sourcePath, rawDataUrl = '') {
    const key = rawDataUrl ? 'data:' + rawDataUrl.slice(0, 64) + ':' + rawDataUrl.length : sourcePath || ''
    if (!key) {
      loadedImg = null
      loadedImgKey = ''
      scheduleRender()
      return
    }
    if (key === loadedImgKey && loadedImg) {
      scheduleRender()
      return
    }
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => {
      if (loadedImgKey !== key) return
      loadedImg = img
      scheduleRender()
    }
    img.onerror = () => {
      if (loadedImgKey !== key) return
      loadedImg = null
      status('封面背景图片读取失败，请重新选择')
      scheduleRender()
    }
    loadedImgKey = key
    img.src = rawDataUrl || imageURL(sourcePath, 'raw')
  }

  /* ---------- Typography Helpers ---------- */
  function applyTextEffect(ctx, color, x, y, w, h) {
    ctx.shadowColor = 'transparent'
    ctx.shadowBlur = 0
    ctx.shadowOffsetX = 0
    ctx.shadowOffsetY = 0
    if (state.textEffect === 'shadow') {
      ctx.shadowColor = isDarkColor(color) ? 'rgba(255,255,255,0.28)' : 'rgba(0,0,0,0.42)'
      ctx.shadowBlur = 18
      ctx.shadowOffsetY = 5
      ctx.fillStyle = color
    } else if (state.textEffect === 'gold') {
      const grad = ctx.createLinearGradient(x, y, x + Math.max(200, w), y + Math.max(120, h))
      grad.addColorStop(0, '#F5DFA3')
      grad.addColorStop(0.45, '#D4AE63')
      grad.addColorStop(0.75, '#F8E7B8')
      grad.addColorStop(1, '#A97E34')
      ctx.fillStyle = grad
      ctx.shadowColor = 'rgba(0,0,0,0.28)'
      ctx.shadowBlur = 10
      ctx.shadowOffsetY = 3
    } else {
      ctx.fillStyle = color
    }
  }

  function measureTracked(ctx, text, spacing) {
    const chars = Array.from(text)
    if (!chars.length) return 0
    let w = 0
    for (let i = 0; i < chars.length; i++) {
      w += ctx.measureText(chars[i]).width
      if (i < chars.length - 1) w += spacing
    }
    return w
  }

  function wrapHorizontal(ctx, text, maxWidth, spacing) {
    const rawLines = String(text || '').split('\n')
    const out = []
    for (const raw of rawLines) {
      if (!raw) {
        out.push('')
        continue
      }
      let line = ''
      for (const ch of Array.from(raw)) {
        const candidate = line + ch
        if (line && measureTracked(ctx, candidate, spacing) > maxWidth) {
          out.push(line)
          line = ch
        } else {
          line = candidate
        }
      }
      if (line) out.push(line)
    }
    return out
  }

  function drawTrackedLine(ctx, text, x, y, align, spacing, strokeColor) {
    const chars = Array.from(text)
    if (!chars.length) return
    const totalW = measureTracked(ctx, text, spacing)
    let curX = align === 'center' ? x - totalW / 2 : align === 'right' ? x - totalW : x
    const prevAlign = ctx.textAlign
    ctx.textAlign = 'left'
    for (let i = 0; i < chars.length; i++) {
      const ch = chars[i]
      if (strokeColor) ctx.strokeText(ch, curX, y)
      ctx.fillText(ch, curX, y)
      curX += ctx.measureText(ch).width + spacing
    }
    ctx.textAlign = prevAlign
  }

  function drawHorizontalBlock(ctx, text, opts) {
    const { x, y, maxWidth, fontSize, weight, family, color, align = 'center', spacing = 0, lineHeight = 1.28, useEffect = false } = opts
    if (!String(text || '').trim()) return { height: 0, lines: 0, lastY: y }
    ctx.save()
    ctx.font = `${weight} ${fontSize}px ${family}`
    ctx.textBaseline = 'top'
    const lines = wrapHorizontal(ctx, text, maxWidth, spacing)
    const step = fontSize * lineHeight
    const totalH = lines.length * step
    if (useEffect) applyTextEffect(ctx, color, x - maxWidth / 2, y, maxWidth, totalH)
    else ctx.fillStyle = color
    let strokeColor = null
    if (useEffect && state.textEffect === 'outline') {
      strokeColor = isDarkColor(color) ? 'rgba(255,255,255,0.8)' : 'rgba(0,0,0,0.65)'
      ctx.strokeStyle = strokeColor
      ctx.lineWidth = Math.max(2, fontSize * 0.032)
      ctx.lineJoin = 'round'
    }
    lines.forEach((ln, i) => {
      drawTrackedLine(ctx, ln, x, y + i * step, align, spacing, strokeColor)
    })
    ctx.restore()
    return { height: totalH, lines: lines.length, lastY: y + totalH }
  }

  function drawVerticalBlock(ctx, text, opts) {
    const { x, y, maxHeight, fontSize, weight, family, color, anchor = 'right', spacing = 8, colGap = 1.42, useEffect = false } = opts
    if (!String(text || '').trim()) return { width: 0, height: 0, bottomY: y, leftX: x }
    ctx.save()
    ctx.font = `${weight} ${fontSize}px ${family}`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    const stepY = fontSize + spacing
    const maxPerCol = Math.max(2, Math.floor(maxHeight / stepY))
    const cols = []
    for (const para of String(text).split('\n')) {
      const chars = Array.from(para)
      if (!chars.length) continue
      for (let i = 0; i < chars.length; i += maxPerCol) {
        cols.push(chars.slice(i, i + maxPerCol))
      }
    }
    if (!cols.length) {
      ctx.restore()
      return { width: 0, height: 0, bottomY: y, leftX: x }
    }
    const stepX = fontSize * colGap
    const totalW = (cols.length - 1) * stepX + fontSize
    const maxLen = Math.max(...cols.map((c) => c.length))
    const totalH = maxLen * stepY
    const startColX =
      anchor === 'center'
        ? x + ((cols.length - 1) * stepX) / 2
        : anchor === 'left'
          ? x + (cols.length - 1) * stepX + fontSize / 2
          : x - fontSize / 2
    if (useEffect) applyTextEffect(ctx, color, startColX - totalW, y, totalW, totalH)
    else ctx.fillStyle = color
    let strokeColor = null
    if (useEffect && state.textEffect === 'outline') {
      strokeColor = isDarkColor(color) ? 'rgba(255,255,255,0.8)' : 'rgba(0,0,0,0.65)'
      ctx.strokeStyle = strokeColor
      ctx.lineWidth = Math.max(2, fontSize * 0.032)
      ctx.lineJoin = 'round'
    }
    cols.forEach((col, ci) => {
      const cx = startColX - ci * stepX
      col.forEach((ch, ri) => {
        const cy = y + fontSize / 2 + ri * stepY
        if (VERTICAL_ROTATE.has(ch)) {
          ctx.save()
          ctx.translate(cx, cy)
          ctx.rotate(Math.PI / 2)
          if (strokeColor) ctx.strokeText(ch, 0, 0)
          ctx.fillText(ch, 0, 0)
          ctx.restore()
        } else if (VERTICAL_NUDGE.has(ch)) {
          if (strokeColor) ctx.strokeText(ch, cx + fontSize * 0.24, cy - fontSize * 0.24)
          ctx.fillText(ch, cx + fontSize * 0.24, cy - fontSize * 0.24)
        } else {
          if (strokeColor) ctx.strokeText(ch, cx, cy)
          ctx.fillText(ch, cx, cy)
        }
      })
    })
    ctx.restore()
    return {
      width: totalW,
      height: totalH,
      bottomY: y + totalH,
      leftX: startColX - (cols.length - 1) * stepX - fontSize / 2,
      rightX: startColX + fontSize / 2,
    }
  }

  /* ---------- Image Drawing with Filters, Clip Shapes, Pan & Zoom ---------- */
  function buildFilterString() {
    const parts = []
    if (state.imgFilter === 'bw') parts.push('grayscale(100%) contrast(1.08)')
    else if (state.imgFilter === 'vintage') parts.push('sepia(36%) contrast(0.95) saturate(0.88) brightness(1.02)')
    else if (state.imgFilter === 'airy') parts.push('brightness(1.08) contrast(0.94) saturate(0.9)')
    else if (state.imgFilter === 'vivid') parts.push('contrast(1.18) saturate(1.22)')
    if (state.imgBlur > 0) parts.push(`blur(${state.imgBlur}px)`)
    return parts.length ? parts.join(' ') : 'none'
  }

  function roundedRectPath(ctx, x, y, w, h, r) {
    const rr = Math.max(0, Math.min(r, w / 2, h / 2))
    ctx.beginPath()
    ctx.moveTo(x + rr, y)
    ctx.arcTo(x + w, y, x + w, y + h, rr)
    ctx.arcTo(x + w, y + h, x, y + h, rr)
    ctx.arcTo(x, y + h, x, y, rr)
    ctx.arcTo(x, y, x + w, y, rr)
    ctx.closePath()
  }

  function archPath(ctx, x, y, w, h) {
    const rad = w / 2
    ctx.beginPath()
    ctx.moveTo(x, y + h)
    ctx.lineTo(x, y + rad)
    ctx.arc(x + rad, y + rad, rad, Math.PI, 0, false)
    ctx.lineTo(x + w, y + h)
    ctx.closePath()
  }

  function drawPhotoInRect(ctx, x, y, w, h, shape = 'rect', radius = 0) {
    if (!loadedImg) return false
    ctx.save()
    if (shape === 'circle') {
      const r = Math.min(w, h) / 2
      ctx.beginPath()
      ctx.arc(x + w / 2, y + h / 2, r, 0, Math.PI * 2)
      ctx.closePath()
      ctx.clip()
    } else if (shape === 'arch') {
      archPath(ctx, x, y, w, h)
      ctx.clip()
    } else if (radius > 0) {
      roundedRectPath(ctx, x, y, w, h, radius)
      ctx.clip()
    } else {
      ctx.beginPath()
      ctx.rect(x, y, w, h)
      ctx.clip()
    }
    const iw = loadedImg.naturalWidth || loadedImg.width
    const ih = loadedImg.naturalHeight || loadedImg.height
    const baseScale = Math.max(w / iw, h / ih)
    const scale = baseScale * (state.imgScale / 100)
    const dw = iw * scale
    const dh = ih * scale
    const dx = x + (w - dw) / 2 + (state.imgX / 100) * (w * 0.55)
    const dy = y + (h - dh) / 2 + (state.imgY / 100) * (h * 0.55)
    ctx.filter = buildFilterString()
    ctx.drawImage(loadedImg, dx, dy, dw, dh)
    ctx.filter = 'none'
    ctx.restore()
    return true
  }

  function drawScrim(ctx, x, y, w, h, dir, opacityPct, baseHex) {
    const a = Math.max(0, Math.min(0.9, opacityPct / 100))
    if (a <= 0 || dir === 'none') return
    ctx.save()
    const dark = isDarkColor(baseHex) ? baseHex : '#0D0F14'
    if (dir === 'uniform') {
      ctx.fillStyle = hexToRgba(dark, a)
      ctx.fillRect(x, y, w, h)
    } else if (dir === 'bottom') {
      const g = ctx.createLinearGradient(x, y + h * 0.22, x, y + h)
      g.addColorStop(0, hexToRgba(dark, 0))
      g.addColorStop(0.55, hexToRgba(dark, a * 0.55))
      g.addColorStop(1, hexToRgba(dark, Math.min(0.95, a * 1.25)))
      ctx.fillStyle = g
      ctx.fillRect(x, y, w, h)
    } else if (dir === 'top') {
      const g = ctx.createLinearGradient(x, y, x, y + h * 0.72)
      g.addColorStop(0, hexToRgba(dark, Math.min(0.95, a * 1.2)))
      g.addColorStop(0.55, hexToRgba(dark, a * 0.45))
      g.addColorStop(1, hexToRgba(dark, 0))
      ctx.fillStyle = g
      ctx.fillRect(x, y, w, h)
    } else if (dir === 'left') {
      const g = ctx.createLinearGradient(x + w * 0.15, y, x + w, y)
      g.addColorStop(0, hexToRgba(state.bg, 0))
      g.addColorStop(0.55, hexToRgba(state.bg, a * 0.65))
      g.addColorStop(1, hexToRgba(state.bg, Math.min(0.95, a * 1.15)))
      ctx.fillStyle = g
      ctx.fillRect(x, y, w, h)
    } else if (dir === 'vignette') {
      const g = ctx.createRadialGradient(x + w / 2, y + h / 2, Math.min(w, h) * 0.2, x + w / 2, y + h / 2, Math.max(w, h) * 0.78)
      g.addColorStop(0, hexToRgba(dark, a * 0.12))
      g.addColorStop(1, hexToRgba(dark, Math.min(0.92, a * 1.25)))
      ctx.fillStyle = g
      ctx.fillRect(x, y, w, h)
    }
    ctx.restore()
  }

  /* ---------- Pure-Text Bespoke Geometric / Literary Motifs ---------- */
  function drawMotif(ctx, rect) {
    const kind = state.motif
    if (!kind || kind === 'none') return
    const { x, y, w, h } = rect
    const cx = x + w / 2
    const cy = y + h / 2
    ctx.save()
    if (kind === 'watermark') {
      const glyph = Array.from(String(state.title || '墨').trim())[0] || '墨'
      ctx.font = `700 ${Math.round(Math.min(w, h) * 0.88)}px ${resolveFontFamily(state.titleFont)}`
      ctx.fillStyle = hexToRgba(state.text, 0.055)
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(glyph, cx, cy + 20)
    } else if (kind === 'rings') {
      ctx.strokeStyle = hexToRgba(state.accent, 0.32)
      ctx.lineWidth = 2.5
      const maxR = Math.min(w, h) * 0.42
      for (let i = 1; i <= 4; i++) {
        ctx.beginPath()
        ctx.arc(cx, cy, (maxR * i) / 4, 0, Math.PI * 2)
        ctx.stroke()
      }
      ctx.fillStyle = hexToRgba(state.accent, 0.14)
      ctx.beginPath()
      ctx.arc(cx, cy, maxR * 0.34, 0, Math.PI * 2)
      ctx.fill()
    } else if (kind === 'sun') {
      const r = Math.min(w, h) * 0.28
      ctx.fillStyle = hexToRgba(state.accent, 0.85)
      ctx.beginPath()
      ctx.arc(cx, cy - r * 0.18, r, 0, Math.PI * 2)
      ctx.fill()
      ctx.strokeStyle = hexToRgba(state.text, 0.35)
      ctx.lineWidth = 2
      for (let i = 0; i < 6; i++) {
        const ly = cy + r * 0.45 + i * 26
        const half = r * (1.25 - i * 0.14)
        ctx.beginPath()
        ctx.moveTo(cx - half, ly)
        ctx.lineTo(cx + half, ly)
        ctx.stroke()
      }
    } else if (kind === 'mountain') {
      const baseY = y + h
      ctx.fillStyle = hexToRgba(state.text, 0.065)
      ctx.beginPath()
      ctx.moveTo(x, baseY)
      ctx.quadraticCurveTo(x + w * 0.26, baseY - h * 0.34, x + w * 0.56, baseY - h * 0.14)
      ctx.quadraticCurveTo(x + w * 0.8, baseY - h * 0.28, x + w, baseY - h * 0.08)
      ctx.lineTo(x + w, baseY)
      ctx.closePath()
      ctx.fill()

      ctx.fillStyle = hexToRgba(state.text, 0.1)
      ctx.beginPath()
      ctx.moveTo(x, baseY)
      ctx.quadraticCurveTo(x + w * 0.32, baseY - h * 0.19, x + w * 0.64, baseY - h * 0.08)
      ctx.quadraticCurveTo(x + w * 0.84, baseY - h * 0.16, x + w, baseY - h * 0.02)
      ctx.lineTo(x + w, baseY)
      ctx.closePath()
      ctx.fill()

      ctx.fillStyle = hexToRgba(state.accent, 0.72)
      ctx.beginPath()
      ctx.arc(x + w * 0.24, baseY - h * 0.32, 34, 0, Math.PI * 2)
      ctx.fill()
    } else if (kind === 'orbits') {
      ctx.strokeStyle = hexToRgba(state.accent, 0.3)
      ctx.lineWidth = 2
      for (let i = 0; i < 3; i++) {
        ctx.save()
        ctx.translate(cx, cy)
        ctx.rotate((i - 1) * 0.48)
        ctx.beginPath()
        ctx.ellipse(0, 0, w * 0.44, h * 0.16, 0, 0, Math.PI * 2)
        ctx.stroke()
        ctx.restore()
      }
      ctx.fillStyle = state.accent
      ctx.beginPath()
      ctx.arc(cx, cy, 10, 0, Math.PI * 2)
      ctx.fill()
    } else if (kind === 'blocks') {
      ctx.fillStyle = hexToRgba(state.accent, 0.82)
      ctx.fillRect(x + w * 0.16, y + h * 0.18, w * 0.38, h * 0.46)
      ctx.fillStyle = hexToRgba(state.text, 0.14)
      ctx.fillRect(x + w * 0.44, y + h * 0.34, w * 0.4, h * 0.44)
      ctx.strokeStyle = hexToRgba(state.text, 0.45)
      ctx.lineWidth = 2.5
      ctx.strokeRect(x + w * 0.3, y + h * 0.26, w * 0.36, h * 0.4)
    }
    ctx.restore()
  }

  /* ---------- Editorial Frames & Spine Crease ---------- */
  function drawFrame(ctx, W, H) {
    const f = state.frame
    if (!f || f === 'none') return
    ctx.save()
    if (f === 'thin') {
      ctx.strokeStyle = hexToRgba(state.text, 0.28)
      ctx.lineWidth = 2
      ctx.strokeRect(56, 56, W - 112, H - 112)
    } else if (f === 'double') {
      const c = hexToRgba(state.accent, 0.72)
      ctx.strokeStyle = c
      ctx.lineWidth = 4
      ctx.strokeRect(54, 54, W - 108, H - 108)
      ctx.lineWidth = 1.6
      ctx.strokeRect(72, 72, W - 144, H - 144)
      // Corner squares
      const sz = 18
      for (const [cx, cy] of [
        [54, 54],
        [W - 54 - sz, 54],
        [54, H - 54 - sz],
        [W - 54 - sz, H - 54 - sz],
      ]) {
        ctx.strokeRect(cx, cy, sz, sz)
      }
    } else if (f === 'brackets') {
      ctx.strokeStyle = state.accent
      ctx.lineWidth = 5
      const m = 64, l = 68
      const corners = [
        [m, m, 1, 1],
        [W - m, m, -1, 1],
        [m, H - m, 1, -1],
        [W - m, H - m, -1, -1],
      ]
      for (const [cx, cy, dx, dy] of corners) {
        ctx.beginPath()
        ctx.moveTo(cx, cy + dy * l)
        ctx.lineTo(cx, cy)
        ctx.lineTo(cx + dx * l, cy)
        ctx.stroke()
      }
    } else if (f === 'topbar') {
      ctx.fillStyle = state.accent
      ctx.fillRect(0, 0, W, 24)
      ctx.fillRect(0, H - 12, W, 12)
    } else if (f === 'spine') {
      const g = ctx.createLinearGradient(0, 0, 76, 0)
      g.addColorStop(0, 'rgba(0,0,0,0.16)')
      g.addColorStop(0.55, 'rgba(0,0,0,0.03)')
      g.addColorStop(0.75, 'rgba(255,255,255,0.16)')
      g.addColorStop(0.84, 'rgba(0,0,0,0.12)')
      g.addColorStop(1, 'rgba(0,0,0,0)')
      ctx.fillStyle = g
      ctx.fillRect(0, 0, 76, H)
    }
    ctx.restore()
  }

  /* ---------- Vermilion Seal (东方印章) ---------- */
  function drawSeal(ctx, x, y) {
    if (!state.sealEnabled) return
    const chars = Array.from(String(state.sealText || '墨').trim()).slice(0, 4)
    if (!chars.length) return
    const size = chars.length === 1 ? 66 : chars.length === 2 ? 70 : 80
    ctx.save()
    ctx.translate(x, y)
    const color = state.sealColor || '#B43326'
    const font = `"Songti SC", "STSong", "Kaiti SC", serif`

    if (state.sealStyle === 'circle') {
      ctx.strokeStyle = color
      ctx.lineWidth = 3.5
      ctx.beginPath()
      ctx.arc(0, 0, size / 2, 0, Math.PI * 2)
      ctx.stroke()
      ctx.fillStyle = color
    } else if (state.sealStyle === 'outline') {
      roundedRectPath(ctx, -size / 2, -size / 2, size, size, 8)
      ctx.strokeStyle = color
      ctx.lineWidth = 4
      ctx.stroke()
      ctx.fillStyle = color
    } else {
      roundedRectPath(ctx, -size / 2, -size / 2, size, size, 8)
      ctx.fillStyle = color
      ctx.fill()
      ctx.strokeStyle = 'rgba(255,255,255,0.28)'
      ctx.lineWidth = 2
      roundedRectPath(ctx, -size / 2 + 5, -size / 2 + 5, size - 10, size - 10, 5)
      ctx.stroke()
      ctx.fillStyle = '#FDF8F2'
    }

    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    if (chars.length === 1) {
      ctx.font = `700 ${Math.round(size * 0.56)}px ${font}`
      ctx.fillText(chars[0], 0, 2)
    } else if (chars.length === 2) {
      ctx.font = `700 ${Math.round(size * 0.36)}px ${font}`
      ctx.fillText(chars[0], 0, -size * 0.2)
      ctx.fillText(chars[1], 0, size * 0.22)
    } else {
      ctx.font = `700 ${Math.round(size * 0.34)}px ${font}`
      const pos = [
        [size * 0.21, -size * 0.2],
        [size * 0.21, size * 0.21],
        [-size * 0.21, -size * 0.2],
        [-size * 0.21, size * 0.21],
      ]
      chars.forEach((ch, idx) => ctx.fillText(ch, pos[idx][0], pos[idx][1]))
    }
    ctx.restore()
  }

  /* ---------- Belly Band (腰封层) ---------- */
  function drawBellyBand(ctx, W, H) {
    if (!state.bandEnabled) return
    const bh = Math.max(150, Math.round((state.bandHeight / 100) * H))
    const by = Math.min(H - bh - 24, Math.round((state.bandY / 100) * H))
    ctx.save()
    // Cast subtle physical shadow above/below band
    ctx.shadowColor = 'rgba(0,0,0,0.2)'
    ctx.shadowBlur = 24
    ctx.shadowOffsetY = 6
    ctx.fillStyle =
      state.bandStyle === 'vellum'
        ? hexToRgba(state.bandBg, 0.78)
        : state.bandBg
    ctx.fillRect(0, by, W, bh)
    ctx.shadowColor = 'transparent'

    // Crisp hairline borders
    ctx.fillStyle = hexToRgba(state.bandTextColor, 0.16)
    ctx.fillRect(0, by, W, 2)
    ctx.fillRect(0, by + bh - 2, W, 2)

    // Left vertical accent stripe
    ctx.fillStyle = state.accent
    ctx.fillRect(72, by + 30, 6, Math.max(40, bh - 60))

    const subFam = resolveFontFamily(state.subFont)
    const titleFam = resolveFontFamily(state.titleFont)
    const bandCopy = state.bandText || state.subtitle || ''
    drawHorizontalBlock(ctx, bandCopy, {
      x: 108,
      y: by + Math.max(26, (bh - 86) / 2),
      maxWidth: W - 220,
      fontSize: Math.max(24, Math.min(40, state.subSize + 4)),
      weight: 600,
      family: titleFam,
      color: state.bandTextColor,
      align: 'left',
      spacing: 3,
      lineHeight: 1.4,
    })
    if (state.publisher) {
      drawHorizontalBlock(ctx, state.publisher, {
        x: W - 76,
        y: by + bh - 52,
        maxWidth: Math.min(460, W * 0.45),
        fontSize: 21,
        weight: 500,
        family: subFam,
        color: hexToRgba(state.bandTextColor, 0.65),
        align: 'right',
        spacing: 3,
      })
    }
    ctx.restore()
  }

  /* ---------- Main Cover Compositor ---------- */
  function renderCover() {
    renderFrame = 0
    const canvas = $('cs-canvas')
    if (!canvas) return
    if (canvas.width !== state.width || canvas.height !== state.height) {
      canvas.width = state.width
      canvas.height = state.height
    }
    const ctx = canvas.getContext('2d')
    const scale = Math.min(canvas.width, canvas.height) / REF_SHORT
    const W = canvas.width / scale
    const H = canvas.height / scale
    ctx.save()
    ctx.scale(scale, scale)

    // 1. Base Background
    if (state.bgMode === 'solid') {
      ctx.fillStyle = state.bg
      ctx.fillRect(0, 0, W, H)
    } else if (state.bgMode === 'radial') {
      const g = ctx.createRadialGradient(W * 0.5, H * 0.35, 60, W * 0.5, H * 0.5, Math.max(W, H) * 0.78)
      g.addColorStop(0, state.bg)
      g.addColorStop(1, state.bg2)
      ctx.fillStyle = g
      ctx.fillRect(0, 0, W, H)
    } else {
      const g = ctx.createLinearGradient(0, 0, W * 0.35, H)
      g.addColorStop(0, state.bg)
      g.addColorStop(1, state.bg2)
      ctx.fillStyle = g
      ctx.fillRect(0, 0, W, H)
    }

    const tpl = state.template
    const titleFam = resolveFontFamily(state.titleFont)
    const subFam = resolveFontFamily(state.subFont)
    const ox = (state.offsetX / 100) * (W * 0.27)
    const oy = (state.offsetY / 100) * (H * 0.25)
    const hasImg = !!loadedImg
    const fit = state.imageFit
    const scrimDir =
      state.overlayDir === 'auto'
        ? (TEMPLATES.find((t) => t.id === tpl)?.defaults.overlayDir || 'bottom')
        : state.overlayDir
    const isVert =
      state.direction === 'vertical' ||
      (state.direction === 'auto' && ['oriental-vertical', 'belly-band', 'letterpress-card'].includes(tpl))

    let autoSealPos = { x: W - 140, y: H - 160 }

    // Helper for overridden photo framing modes
    const drawOverriddenPhoto = () => {
      if (!hasImg || fit === 'auto') return false
      if (fit === 'full') {
        drawPhotoInRect(ctx, 0, 0, W, H, 'rect', 0)
        drawScrim(ctx, 0, 0, W, H, scrimDir, state.overlayOpacity, state.bg)
      } else if (fit === 'top') {
        drawPhotoInRect(ctx, 0, 0, W, H * 0.56, 'rect', 0)
        drawScrim(ctx, 0, 0, W, H * 0.56, scrimDir, state.overlayOpacity * 0.7, state.bg)
      } else if (fit === 'bottom') {
        drawPhotoInRect(ctx, 0, H * 0.44, W, H * 0.56, 'rect', 0)
        drawScrim(ctx, 0, H * 0.44, W, H * 0.56, scrimDir, state.overlayOpacity * 0.7, state.bg)
      } else if (fit === 'card') {
        drawPhotoInRect(ctx, Math.round(W * 0.11), Math.round(H * 0.085), Math.round(W * 0.78), Math.round(H * 0.51), 'rect', state.imgRadius)
      } else if (fit === 'arch') {
        drawPhotoInRect(ctx, Math.round(W * 0.14), Math.round(H * 0.08), Math.round(W * 0.72), Math.round(H * 0.53), 'arch', 0)
      } else if (fit === 'circle') {
        const d = Math.round(Math.min(W * 0.65, H * 0.52))
        drawPhotoInRect(ctx, Math.round((W - d) / 2), Math.round(H * 0.11), d, d, 'circle', 0)
      }
      return true
    }

    const drewOverride = drawOverriddenPhoto()

    /* ---------- Template Compositions ---------- */
    if (tpl === 'oriental-vertical') {
      if (!drewOverride) {
        if (hasImg) {
          drawPhotoInRect(ctx, 0, 0, W, H, 'rect', 0)
          drawScrim(ctx, 0, 0, W, H, scrimDir, state.overlayOpacity, state.bg)
        } else {
          drawMotif(ctx, { x: 0, y: H * 0.45, w: W, h: H * 0.55 })
        }
      }
      // Subtle top-left series micro-label
      if (state.series) {
        drawHorizontalBlock(ctx, state.series, {
          x: 118,
          y: Math.round(H * 0.052),
          maxWidth: Math.min(500, W * 0.45),
          fontSize: 22,
          weight: 500,
          family: subFam,
          color: state.subtext,
          align: 'left',
          spacing: 5,
        })
      }
      if (isVert) {
        const titleTopY = Math.round(H * 0.105) + oy
        const titleSizeClamped = Math.min(state.titleSize, Math.round(H * 0.082))
        const res = drawVerticalBlock(ctx, state.title, {
          x: W - Math.round(W * 0.116) + ox,
          y: titleTopY,
          maxHeight: Math.round(H * 0.62),
          fontSize: titleSizeClamped,
          weight: state.titleWeight,
          family: titleFam,
          color: state.text,
          anchor: 'right',
          spacing: state.letterSpacing,
          useEffect: true,
        })
        // Delicate vertical accent rule left of title
        const ruleX = Math.max(120, res.leftX - 54)
        ctx.fillStyle = hexToRgba(state.accent, 0.55)
        ctx.fillRect(ruleX, titleTopY + 10, 2.5, Math.min(Math.round(H * 0.28), Math.max(140, res.height * 0.6)))
        if (state.subtitle) {
          drawVerticalBlock(ctx, state.subtitle, {
            x: ruleX - 28,
            y: titleTopY + 28,
            maxHeight: Math.round(H * 0.52),
            fontSize: state.subSize,
            weight: 400,
            family: subFam,
            color: state.subtext,
            anchor: 'right',
            spacing: Math.max(4, Math.round(state.letterSpacing * 0.5)),
          })
        }
        if (state.author) {
          drawVerticalBlock(ctx, state.author + '  著', {
            x: 166,
            y: Math.round(H * 0.68),
            maxHeight: Math.round(H * 0.24),
            fontSize: Math.max(24, state.subSize + 2),
            weight: 500,
            family: subFam,
            color: state.text,
            anchor: 'left',
            spacing: 8,
          })
        }
        autoSealPos = { x: res.rightX - titleSizeClamped / 2, y: Math.min(H - 120, res.bottomY + 58) }
      } else {
        const align = state.align === 'auto' ? 'right' : state.align
        const tx = align === 'left' ? 118 : align === 'center' ? W / 2 : W - 108
        const res = drawHorizontalBlock(ctx, state.title, {
          x: tx + ox,
          y: Math.round(H * 0.15) + oy,
          maxWidth: W - 220,
          fontSize: Math.min(state.titleSize, Math.round(H * 0.088)),
          weight: state.titleWeight,
          family: titleFam,
          color: state.text,
          align,
          spacing: state.letterSpacing,
          lineHeight: state.lineHeight,
          useEffect: true,
        })
        if (state.subtitle) {
          drawHorizontalBlock(ctx, state.subtitle, {
            x: tx + ox,
            y: res.lastY + 34,
            maxWidth: W - 220,
            fontSize: state.subSize,
            weight: 400,
            family: subFam,
            color: state.subtext,
            align,
            spacing: 4,
          })
        }
        if (state.author) {
          drawHorizontalBlock(ctx, state.author, {
            x: 118,
            y: H - 166,
            maxWidth: Math.min(600, W * 0.55),
            fontSize: state.subSize + 4,
            weight: 500,
            family: subFam,
            color: state.text,
            align: 'left',
            spacing: 5,
          })
        }
        autoSealPos = { x: W - 140, y: H - 140 }
      }
      if (state.publisher && !state.bandEnabled) {
        drawHorizontalBlock(ctx, state.publisher, {
          x: 118,
          y: H - 88,
          maxWidth: W - 280,
          fontSize: 20,
          weight: 400,
          family: subFam,
          color: hexToRgba(state.subtext, 0.82),
          align: 'left',
          spacing: 4,
        })
      }
    } else if (tpl === 'swiss-marber') {
      // Top 1/3 Marber typographic grid band
      const bandH = Math.max(430, Math.round(H * 0.333))
      ctx.fillStyle = state.bandBg
      ctx.fillRect(0, 0, W, bandH)
      // Bottom 2/3 art/color zone
      if (!drewOverride) {
        if (hasImg) {
          drawPhotoInRect(ctx, 0, bandH, W, H - bandH, 'rect', 0)
          drawScrim(ctx, 0, bandH, W, H - bandH, scrimDir, state.overlayOpacity * 0.6, state.bg)
        } else {
          drawMotif(ctx, { x: 0, y: bandH, w: W, h: H - bandH })
        }
      }
      // Crisp Swiss architectural hairlines
      ctx.fillStyle = state.bandTextColor
      ctx.fillRect(0, bandH - 4, W, 4)
      ctx.fillStyle = hexToRgba(state.bandTextColor, 0.2)
      ctx.fillRect(88, 122, W - 176, 2)

      // Top colophon row
      if (state.series) {
        drawHorizontalBlock(ctx, state.series, {
          x: 88,
          y: 68,
          maxWidth: Math.round(W * 0.54),
          fontSize: 22,
          weight: 600,
          family: subFam,
          color: hexToRgba(state.bandTextColor, 0.72),
          align: 'left',
          spacing: 5,
        })
      }
      if (state.author) {
        drawHorizontalBlock(ctx, state.author, {
          x: W - 88,
          y: 68,
          maxWidth: Math.round(W * 0.36),
          fontSize: 24,
          weight: 600,
          family: subFam,
          color: state.bandTextColor,
          align: 'right',
          spacing: 3,
        })
      }
      const align = state.align === 'auto' ? 'left' : state.align
      const tx = align === 'center' ? W / 2 : align === 'right' ? W - 88 : 88
      const res = drawHorizontalBlock(ctx, state.title, {
        x: tx + ox,
        y: Math.round(bandH * 0.28) + oy * 0.45,
        maxWidth: W - 176,
        fontSize: Math.min(state.titleSize, Math.round(bandH * 0.22)),
        weight: state.titleWeight,
        family: titleFam,
        color: state.bandTextColor,
        align,
        spacing: state.letterSpacing,
        lineHeight: state.lineHeight,
        useEffect: true,
      })
      if (state.subtitle) {
        drawHorizontalBlock(ctx, state.subtitle, {
          x: tx + ox,
          y: Math.min(bandH - 68, res.lastY + 22),
          maxWidth: W - 176,
          fontSize: state.subSize,
          weight: 400,
          family: subFam,
          color: hexToRgba(state.bandTextColor, 0.68),
          align,
          spacing: 3,
        })
      }
      if (state.publisher && !state.bandEnabled) {
        const pubColor = hasImg ? '#FFFFFF' : isDarkColor(state.bg) ? '#F4EFE6' : state.text
        drawHorizontalBlock(ctx, state.publisher, {
          x: 88,
          y: H - 82,
          maxWidth: W - 176,
          fontSize: 22,
          weight: 500,
          family: subFam,
          color: hexToRgba(pubColor, 0.85),
          align: 'left',
          spacing: 5,
        })
      }
      autoSealPos = { x: W - 126, y: bandH - 88 }
    } else if (tpl === 'gallery-window') {
      const winX = Math.round(W * 0.123)
      const winY = Math.round(H * 0.09)
      const winW = W - winX * 2
      const winH = Math.round(H * 0.51)
      if (!drewOverride) {
        if (hasImg) {
          ctx.save()
          ctx.shadowColor = 'rgba(0,0,0,0.14)'
          ctx.shadowBlur = 32
          ctx.shadowOffsetY = 12
          ctx.fillStyle = state.bg2
          roundedRectPath(ctx, winX, winY, winW, winH, state.imgRadius)
          ctx.fill()
          ctx.restore()
          drawPhotoInRect(ctx, winX, winY, winW, winH, 'rect', state.imgRadius)
          ctx.strokeStyle = hexToRgba(state.text, 0.14)
          ctx.lineWidth = 2
          roundedRectPath(ctx, winX, winY, winW, winH, state.imgRadius)
          ctx.stroke()
        } else {
          ctx.fillStyle = hexToRgba(state.bg2, 0.72)
          roundedRectPath(ctx, winX, winY, winW, winH, state.imgRadius)
          ctx.fill()
          ctx.strokeStyle = hexToRgba(state.text, 0.14)
          ctx.lineWidth = 2
          roundedRectPath(ctx, winX, winY, winW, winH, state.imgRadius)
          ctx.stroke()
          drawMotif(ctx, { x: winX, y: winY, w: winW, h: winH })
        }
      }
      if (state.series) {
        drawHorizontalBlock(ctx, state.series, {
          x: W / 2,
          y: Math.round(H * 0.046),
          maxWidth: W - 200,
          fontSize: 21,
          weight: 500,
          family: subFam,
          color: state.subtext,
          align: 'center',
          spacing: 8,
        })
      }
      const align = state.align === 'auto' ? 'center' : state.align
      const tx = align === 'left' ? winX : align === 'right' ? W - winX : W / 2
      const res = drawHorizontalBlock(ctx, state.title, {
        x: tx + ox,
        y: winY + winH + Math.round(H * 0.04) + oy * 0.5,
        maxWidth: W - 220,
        fontSize: Math.min(state.titleSize, Math.round(H * 0.072)),
        weight: state.titleWeight,
        family: titleFam,
        color: state.text,
        align,
        spacing: state.letterSpacing,
        lineHeight: state.lineHeight,
        useEffect: true,
      })
      // Subtle centered accent rule
      ctx.fillStyle = state.accent
      const rx = align === 'left' ? winX : align === 'right' ? W - winX - 80 : W / 2 - 40
      ctx.fillRect(rx, res.lastY + 22, 80, 3)
      if (state.subtitle) {
        drawHorizontalBlock(ctx, state.subtitle, {
          x: tx + ox,
          y: res.lastY + 44,
          maxWidth: W - 240,
          fontSize: state.subSize,
          weight: 400,
          family: subFam,
          color: state.subtext,
          align,
          spacing: 3,
        })
      }
      if (state.author) {
        drawHorizontalBlock(ctx, state.author, {
          x: W / 2,
          y: H - Math.max(140, Math.round(H * 0.1)),
          maxWidth: W - 240,
          fontSize: state.subSize + 4,
          weight: 600,
          family: subFam,
          color: state.text,
          align: 'center',
          spacing: 6,
        })
      }
      if (state.publisher && !state.bandEnabled) {
        drawHorizontalBlock(ctx, state.publisher, {
          x: W / 2,
          y: H - 82,
          maxWidth: W - 240,
          fontSize: 20,
          weight: 400,
          family: subFam,
          color: hexToRgba(state.subtext, 0.78),
          align: 'center',
          spacing: 5,
        })
      }
      autoSealPos = { x: W - winX - 30, y: winY + winH + 54 }
    } else if (tpl === 'cinema-bleed') {
      if (!drewOverride) {
        if (hasImg) {
          drawPhotoInRect(ctx, 0, 0, W, H, 'rect', 0)
          drawScrim(ctx, 0, 0, W, H, scrimDir, Math.max(24, state.overlayOpacity), state.bg)
        } else {
          drawMotif(ctx, { x: 0, y: Math.round(H * 0.067), w: W, h: Math.round(H * 0.6) })
        }
      }
      if (state.series) {
        drawHorizontalBlock(ctx, state.series, {
          x: W / 2,
          y: Math.round(H * 0.062),
          maxWidth: W - 180,
          fontSize: 22,
          weight: 500,
          family: subFam,
          color: hexToRgba(state.text, 0.78),
          align: 'center',
          spacing: 10,
        })
      }
      const align = state.align === 'auto' ? 'center' : state.align
      const tx = align === 'left' ? 104 : align === 'right' ? W - 104 : W / 2
      if (isVert) {
        const res = drawVerticalBlock(ctx, state.title, {
          x: W / 2 + ox,
          y: Math.round(H * 0.165) + oy,
          maxHeight: Math.round(H * 0.54),
          fontSize: Math.min(state.titleSize, Math.round(H * 0.082)),
          weight: state.titleWeight,
          family: titleFam,
          color: state.text,
          anchor: 'center',
          spacing: state.letterSpacing,
          useEffect: true,
        })
        autoSealPos = { x: W / 2, y: Math.min(H - 180, res.bottomY + 62) }
      } else {
        const res = drawHorizontalBlock(ctx, state.title, {
          x: tx + ox,
          y: Math.round(H * 0.58) + oy,
          maxWidth: W - 180,
          fontSize: Math.min(state.titleSize, Math.round(H * 0.088)),
          weight: state.titleWeight,
          family: titleFam,
          color: state.text,
          align,
          spacing: state.letterSpacing,
          lineHeight: state.lineHeight,
          useEffect: true,
        })
        ctx.fillStyle = state.accent
        const rx = align === 'left' ? 104 : align === 'right' ? W - 224 : W / 2 - 60
        ctx.fillRect(rx, res.lastY + 24, 120, 3)
        if (state.subtitle) {
          drawHorizontalBlock(ctx, state.subtitle, {
            x: tx + ox,
            y: res.lastY + 48,
            maxWidth: W - 200,
            fontSize: state.subSize,
            weight: 400,
            family: subFam,
            color: state.subtext,
            align,
            spacing: 4,
          })
        }
        autoSealPos = { x: W - 140, y: 150 }
      }
      if (state.author) {
        drawHorizontalBlock(ctx, state.author, {
          x: tx,
          y: H - Math.max(150, Math.round(H * 0.122)),
          maxWidth: W - 200,
          fontSize: state.subSize + 6,
          weight: 500,
          family: subFam,
          color: state.text,
          align,
          spacing: 8,
        })
      }
      if (state.publisher && !state.bandEnabled) {
        drawHorizontalBlock(ctx, state.publisher, {
          x: W / 2,
          y: H - 86,
          maxWidth: W - 200,
          fontSize: 20,
          weight: 400,
          family: subFam,
          color: hexToRgba(state.text, 0.68),
          align: 'center',
          spacing: 6,
        })
      }
    } else if (tpl === 'editorial-split') {
      const splitY = Math.round(H * 0.578)
      const bottomH = H - splitY
      if (!drewOverride) {
        if (hasImg) {
          drawPhotoInRect(ctx, 0, 0, W, splitY, 'rect', 0)
          drawScrim(ctx, 0, 0, W, splitY, scrimDir, state.overlayOpacity * 0.45, state.bg)
        } else {
          drawMotif(ctx, { x: 0, y: Math.round(H * 0.045), w: W, h: splitY - Math.round(H * 0.068) })
        }
      }
      // Solid contrasting bottom editorial block
      ctx.fillStyle = state.bandBg
      ctx.fillRect(0, splitY, W, bottomH)
      ctx.fillStyle = state.accent
      ctx.fillRect(0, splitY, W, 8)

      if (state.series) {
        ctx.fillStyle = state.accent
        const tagW = Math.min(480, Math.max(180, state.series.length * 18 + 52))
        roundedRectPath(ctx, 88, 72, tagW, 46, 999)
        ctx.fill()
        drawHorizontalBlock(ctx, state.series, {
          x: 88 + tagW / 2,
          y: 84,
          maxWidth: tagW - 24,
          fontSize: 20,
          weight: 600,
          family: subFam,
          color: isDarkColor(state.accent) ? '#FFFFFF' : '#181A1F',
          align: 'center',
          spacing: 3,
        })
      }
      const align = state.align === 'auto' ? 'left' : state.align
      const tx = align === 'center' ? W / 2 : align === 'right' ? W - 92 : 92
      const res = drawHorizontalBlock(ctx, state.title, {
        x: tx + ox,
        y: splitY + Math.round(bottomH * 0.115) + oy * 0.4,
        maxWidth: W - 184,
        fontSize: Math.min(state.titleSize, Math.round(bottomH * 0.175)),
        weight: state.titleWeight,
        family: titleFam,
        color: state.bandTextColor,
        align,
        spacing: state.letterSpacing,
        lineHeight: state.lineHeight,
        useEffect: true,
      })
      if (state.subtitle) {
        drawHorizontalBlock(ctx, state.subtitle, {
          x: tx + ox,
          y: res.lastY + 24,
          maxWidth: W - 184,
          fontSize: state.subSize,
          weight: 400,
          family: subFam,
          color: hexToRgba(state.bandTextColor, 0.72),
          align,
          spacing: 3,
        })
      }
      if (state.author) {
        drawHorizontalBlock(ctx, state.author, {
          x: 92,
          y: H - 108,
          maxWidth: Math.round(W * 0.46),
          fontSize: state.subSize + 4,
          weight: 600,
          family: subFam,
          color: state.bandTextColor,
          align: 'left',
          spacing: 4,
        })
      }
      if (state.publisher && !state.bandEnabled) {
        drawHorizontalBlock(ctx, state.publisher, {
          x: W - 92,
          y: H - 104,
          maxWidth: Math.round(W * 0.42),
          fontSize: 21,
          weight: 400,
          family: subFam,
          color: hexToRgba(state.bandTextColor, 0.65),
          align: 'right',
          spacing: 4,
        })
      }
      autoSealPos = { x: W - 138, y: splitY + 124 }
    } else if (tpl === 'classic-frame') {
      if (!drewOverride && hasImg) {
        drawPhotoInRect(ctx, 72, 72, W - 144, H - 144, 'rect', 0)
        drawScrim(ctx, 72, 72, W - 144, H - 144, scrimDir, Math.max(42, state.overlayOpacity), state.bg)
      }
      if (state.series) {
        drawHorizontalBlock(ctx, state.series, {
          x: W / 2,
          y: Math.round(H * 0.093),
          maxWidth: W - 280,
          fontSize: 22,
          weight: 500,
          family: subFam,
          color: state.accent,
          align: 'center',
          spacing: 9,
        })
      }
      const align = state.align === 'auto' ? 'center' : state.align
      const tx = align === 'left' ? 140 : align === 'right' ? W - 140 : W / 2
      const res = drawHorizontalBlock(ctx, state.title, {
        x: tx + ox,
        y: Math.round(H * 0.245) + oy,
        maxWidth: W - 260,
        fontSize: Math.min(state.titleSize, Math.round(H * 0.088)),
        weight: state.titleWeight,
        family: titleFam,
        color: state.text,
        align,
        spacing: state.letterSpacing,
        lineHeight: state.lineHeight,
        useEffect: true,
      })
      // Classic diamond ornament divider
      const divY = res.lastY + Math.round(H * 0.032)
      ctx.strokeStyle = hexToRgba(state.accent, 0.65)
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.moveTo(W / 2 - 190, divY)
      ctx.lineTo(W / 2 - 26, divY)
      ctx.moveTo(W / 2 + 26, divY)
      ctx.lineTo(W / 2 + 190, divY)
      ctx.stroke()
      ctx.fillStyle = state.accent
      ctx.beginPath()
      ctx.moveTo(W / 2, divY - 12)
      ctx.lineTo(W / 2 + 12, divY)
      ctx.lineTo(W / 2, divY + 12)
      ctx.lineTo(W / 2 - 12, divY)
      ctx.closePath()
      ctx.fill()

      if (state.subtitle) {
        drawHorizontalBlock(ctx, state.subtitle, {
          x: tx + ox,
          y: divY + 42,
          maxWidth: W - 280,
          fontSize: state.subSize,
          weight: 400,
          family: subFam,
          color: state.subtext,
          align,
          spacing: 4,
          lineHeight: 1.55,
        })
      }
      if (state.author) {
        drawHorizontalBlock(ctx, state.author, {
          x: W / 2,
          y: H - Math.max(210, Math.round(H * 0.183)),
          maxWidth: W - 280,
          fontSize: state.subSize + 8,
          weight: 500,
          family: titleFam,
          color: state.text,
          align: 'center',
          spacing: 10,
        })
      }
      if (state.publisher && !state.bandEnabled) {
        drawHorizontalBlock(ctx, state.publisher, {
          x: W / 2,
          y: H - Math.max(120, Math.round(H * 0.1)),
          maxWidth: W - 280,
          fontSize: 21,
          weight: 400,
          family: subFam,
          color: hexToRgba(state.accent, 0.85),
          align: 'center',
          spacing: 7,
        })
      }
      autoSealPos = { x: W / 2, y: H - Math.max(280, Math.round(H * 0.24)) }
    } else if (tpl === 'poster-typo') {
      if (!drewOverride) {
        if (hasImg) {
          drawPhotoInRect(ctx, 0, 0, W, H, 'rect', 0)
          drawScrim(ctx, 0, 0, W, H, scrimDir, Math.max(45, state.overlayOpacity), state.bg)
        } else {
          drawMotif(ctx, { x: 0, y: 0, w: W, h: H })
        }
      }
      if (state.series) {
        drawHorizontalBlock(ctx, state.series, {
          x: 84,
          y: Math.round(H * 0.058),
          maxWidth: W - 168,
          fontSize: 24,
          weight: 600,
          family: subFam,
          color: state.accent,
          align: 'left',
          spacing: 6,
        })
      }
      const align = state.align === 'auto' ? 'left' : state.align
      const tx = align === 'center' ? W / 2 : align === 'right' ? W - 84 : 84
      const res = drawHorizontalBlock(ctx, state.title, {
        x: tx + ox,
        y: Math.round(H * 0.13) + oy,
        maxWidth: W - 168,
        fontSize: Math.round(Math.min(state.titleSize * 1.28, H * 0.115)),
        weight: Math.max(700, state.titleWeight),
        family: titleFam,
        color: state.text,
        align,
        spacing: Math.max(-2, state.letterSpacing - 4),
        lineHeight: Math.max(0.98, state.lineHeight - 0.14),
        useEffect: true,
      })
      ctx.fillStyle = state.accent
      ctx.fillRect(84, res.lastY + 40, W - 168, 6)
      if (state.subtitle) {
        drawHorizontalBlock(ctx, state.subtitle, {
          x: tx + ox,
          y: res.lastY + 76,
          maxWidth: W - 168,
          fontSize: state.subSize + 4,
          weight: 400,
          family: subFam,
          color: state.subtext,
          align,
          spacing: 2,
          lineHeight: 1.5,
        })
      }
      // Bottom Swiss rule metadata bar
      ctx.fillStyle = hexToRgba(state.text, 0.22)
      ctx.fillRect(84, H - 172, W - 168, 2)
      if (state.author) {
        drawHorizontalBlock(ctx, state.author, {
          x: 84,
          y: H - 134,
          maxWidth: Math.round(W * 0.48),
          fontSize: state.subSize + 6,
          weight: 600,
          family: subFam,
          color: state.text,
          align: 'left',
          spacing: 3,
        })
      }
      if (state.publisher && !state.bandEnabled) {
        drawHorizontalBlock(ctx, state.publisher, {
          x: W - 84,
          y: H - 128,
          maxWidth: Math.round(W * 0.42),
          fontSize: 22,
          weight: 500,
          family: subFam,
          color: state.subtext,
          align: 'right',
          spacing: 4,
        })
      }
      autoSealPos = { x: W - 132, y: 120 }
    } else if (tpl === 'belly-band') {
      if (!drewOverride) {
        if (hasImg) {
          drawPhotoInRect(ctx, 0, 0, W, H, 'rect', 0)
          drawScrim(ctx, 0, 0, W, H, scrimDir, state.overlayOpacity * 0.55, state.bg)
        } else {
          drawMotif(ctx, { x: 80, y: Math.round(H * 0.068), w: W - 160, h: Math.round(H * 0.6) })
        }
      }
      if (isVert) {
        const titleSizeClamped = Math.min(state.titleSize, Math.round(H * 0.08))
        const res = drawVerticalBlock(ctx, state.title, {
          x: W - Math.round(W * 0.13) + ox,
          y: Math.round(H * 0.09) + oy,
          maxHeight: Math.round(H * 0.52),
          fontSize: titleSizeClamped,
          weight: state.titleWeight,
          family: titleFam,
          color: state.text,
          anchor: 'right',
          spacing: state.letterSpacing,
          useEffect: true,
        })
        if (state.author) {
          drawVerticalBlock(ctx, state.author, {
            x: res.leftX - 54,
            y: Math.round(H * 0.116) + oy,
            maxHeight: Math.round(H * 0.34),
            fontSize: state.subSize + 4,
            weight: 500,
            family: subFam,
            color: state.subtext,
            anchor: 'right',
            spacing: 8,
          })
        }
        autoSealPos = { x: res.rightX - titleSizeClamped / 2, y: Math.min(Math.round(H * 0.64), res.bottomY + 56) }
      } else {
        const align = state.align === 'auto' ? 'center' : state.align
        const tx = align === 'left' ? 110 : align === 'right' ? W - 110 : W / 2
        const res = drawHorizontalBlock(ctx, state.title, {
          x: tx + ox,
          y: Math.round(H * 0.16) + oy,
          maxWidth: W - 220,
          fontSize: Math.min(state.titleSize, Math.round(H * 0.088)),
          weight: state.titleWeight,
          family: titleFam,
          color: state.text,
          align,
          spacing: state.letterSpacing,
          lineHeight: state.lineHeight,
          useEffect: true,
        })
        if (state.author) {
          drawHorizontalBlock(ctx, state.author, {
            x: tx + ox,
            y: res.lastY + 38,
            maxWidth: W - 220,
            fontSize: state.subSize + 4,
            weight: 500,
            family: subFam,
            color: state.subtext,
            align,
            spacing: 6,
          })
        }
        autoSealPos = { x: W - 140, y: 150 }
      }
      if (state.series) {
        drawHorizontalBlock(ctx, state.series, {
          x: 118,
          y: Math.round(H * 0.06),
          maxWidth: Math.min(500, W * 0.45),
          fontSize: 21,
          weight: 500,
          family: subFam,
          color: state.subtext,
          align: 'left',
          spacing: 5,
        })
      }
    } else if (tpl === 'zine-diagonal') {
      // Top-left bold asymmetric header + middle framed image/motif
      const artX = Math.round(W * 0.093)
      const artY = Math.round(H * 0.372)
      const artW = W - artX * 2
      const artH = Math.round(H * 0.456)
      if (!drewOverride) {
        if (hasImg) {
          drawPhotoInRect(ctx, artX, artY, artW, artH, 'rect', state.imgRadius)
          ctx.strokeStyle = hexToRgba(state.accent, 0.55)
          ctx.lineWidth = 3
          roundedRectPath(ctx, artX, artY, artW, artH, state.imgRadius)
          ctx.stroke()
        } else {
          ctx.fillStyle = hexToRgba(state.bg2, 0.85)
          roundedRectPath(ctx, artX, artY, artW, artH, state.imgRadius)
          ctx.fill()
          ctx.strokeStyle = hexToRgba(state.accent, 0.38)
          ctx.lineWidth = 2
          roundedRectPath(ctx, artX, artY, artW, artH, state.imgRadius)
          ctx.stroke()
          drawMotif(ctx, { x: artX, y: artY, w: artW, h: artH })
        }
      }
      if (state.series) {
        drawHorizontalBlock(ctx, state.series, {
          x: artX,
          y: Math.round(H * 0.068),
          maxWidth: Math.round(W * 0.6),
          fontSize: 22,
          weight: 600,
          family: subFam,
          color: state.accent,
          align: 'left',
          spacing: 6,
        })
      }
      const align = state.align === 'auto' ? 'left' : state.align
      const tx = align === 'center' ? W / 2 : align === 'right' ? W - artX : artX
      const res = drawHorizontalBlock(ctx, state.title, {
        x: tx + ox,
        y: Math.round(H * 0.11) + oy * 0.45,
        maxWidth: artW,
        fontSize: Math.min(state.titleSize, Math.round(H * 0.075)),
        weight: state.titleWeight,
        family: titleFam,
        color: state.text,
        align,
        spacing: state.letterSpacing,
        lineHeight: state.lineHeight,
        useEffect: true,
      })
      if (state.subtitle) {
        drawHorizontalBlock(ctx, state.subtitle, {
          x: tx + ox,
          y: Math.min(artY - 64, res.lastY + 22),
          maxWidth: artW,
          fontSize: state.subSize,
          weight: 400,
          family: subFam,
          color: state.subtext,
          align,
          spacing: 3,
        })
      }
      if (state.author) {
        drawHorizontalBlock(ctx, state.author, {
          x: artX,
          y: H - Math.max(120, Math.round(H * 0.088)),
          maxWidth: Math.round(W * 0.44),
          fontSize: state.subSize + 4,
          weight: 600,
          family: subFam,
          color: state.text,
          align: 'left',
          spacing: 4,
        })
      }
      if (state.publisher && !state.bandEnabled) {
        drawHorizontalBlock(ctx, state.publisher, {
          x: W - artX,
          y: H - Math.max(116, Math.round(H * 0.086)),
          maxWidth: Math.round(W * 0.42),
          fontSize: 21,
          weight: 500,
          family: subFam,
          color: state.subtext,
          align: 'right',
          spacing: 4,
        })
      }
      autoSealPos = { x: W - 150, y: 150 }
    } else if (tpl === 'letterpress-card') {
      if (!drewOverride && hasImg) {
        drawPhotoInRect(ctx, 0, 0, W, H, 'rect', 0)
        drawScrim(ctx, 0, 0, W, H, scrimDir, Math.max(36, state.overlayOpacity), state.bg)
      }
      // Elevated tipped-in cream title plate
      const cardW = Math.min(W - 180, isVert ? Math.round(W * 0.45) : Math.round(W * 0.68))
      const cardH = Math.min(H - 260, isVert ? Math.round(H * 0.58) : Math.round(H * 0.46))
      const cardX = (W - cardW) / 2 + ox * 0.5
      const cardY = Math.round((H - cardH) * 0.42) + oy * 0.5
      ctx.save()
      ctx.shadowColor = 'rgba(0,0,0,0.34)'
      ctx.shadowBlur = 42
      ctx.shadowOffsetY = 16
      ctx.fillStyle = state.bandBg
      roundedRectPath(ctx, cardX, cardY, cardW, cardH, 10)
      ctx.fill()
      ctx.restore()
      ctx.strokeStyle = hexToRgba(state.bandTextColor, 0.28)
      ctx.lineWidth = 2
      roundedRectPath(ctx, cardX + 20, cardY + 20, cardW - 40, cardH - 40, 6)
      ctx.stroke()

      if (isVert) {
        const titleSizeClamped = Math.min(state.titleSize, Math.round(cardH * 0.105))
        const res = drawVerticalBlock(ctx, state.title, {
          x: cardX + cardW * 0.54,
          y: cardY + Math.round(cardH * 0.092),
          maxHeight: cardH - Math.round(cardH * 0.27),
          fontSize: titleSizeClamped,
          weight: state.titleWeight,
          family: titleFam,
          color: state.bandTextColor,
          anchor: 'center',
          spacing: state.letterSpacing,
          useEffect: true,
        })
        if (state.author) {
          drawVerticalBlock(ctx, state.author, {
            x: cardX + Math.max(76, Math.round(cardW * 0.17)),
            y: cardY + cardH - Math.min(440, Math.round(cardH * 0.42)),
            maxHeight: Math.min(340, Math.round(cardH * 0.34)),
            fontSize: Math.max(24, state.subSize),
            weight: 500,
            family: subFam,
            color: hexToRgba(state.bandTextColor, 0.72),
            anchor: 'left',
            spacing: 8,
          })
        }
        autoSealPos = { x: cardX + cardW * 0.54, y: Math.min(cardY + cardH - 76, res.bottomY + 58) }
      } else {
        const res = drawHorizontalBlock(ctx, state.title, {
          x: cardX + cardW / 2,
          y: cardY + Math.round(cardH * 0.18),
          maxWidth: cardW - 120,
          fontSize: Math.min(state.titleSize, Math.round(cardH * 0.16)),
          weight: state.titleWeight,
          family: titleFam,
          color: state.bandTextColor,
          align: 'center',
          spacing: state.letterSpacing,
          lineHeight: state.lineHeight,
          useEffect: true,
        })
        if (state.subtitle) {
          drawHorizontalBlock(ctx, state.subtitle, {
            x: cardX + cardW / 2,
            y: res.lastY + 28,
            maxWidth: cardW - 140,
            fontSize: state.subSize,
            weight: 400,
            family: subFam,
            color: hexToRgba(state.bandTextColor, 0.68),
            align: 'center',
            spacing: 3,
          })
        }
        if (state.author) {
          drawHorizontalBlock(ctx, state.author, {
            x: cardX + cardW / 2,
            y: cardY + cardH - 108,
            maxWidth: cardW - 120,
            fontSize: state.subSize + 4,
            weight: 600,
            family: subFam,
            color: state.bandTextColor,
            align: 'center',
            spacing: 6,
          })
        }
        autoSealPos = { x: cardX + cardW - 86, y: cardY + cardH - 86 }
      }
      if (state.publisher && !state.bandEnabled) {
        drawHorizontalBlock(ctx, state.publisher, {
          x: W / 2,
          y: H - Math.max(92, Math.round(H * 0.075)),
          maxWidth: W - 200,
          fontSize: 22,
          weight: 500,
          family: subFam,
          color: hexToRgba(state.text, 0.78),
          align: 'center',
          spacing: 6,
        })
      }
    }

    // 2. Paper / Cloth / Film Texture Overlay
    const pat = getTexturePattern(ctx, state.texture)
    if (pat && state.textureAlpha > 0) {
      ctx.save()
      ctx.globalAlpha = state.textureAlpha / 100
      ctx.fillStyle = pat
      ctx.fillRect(0, 0, W, H)
      ctx.restore()
    }

    // 3. Editorial Frame / Spine Crease
    drawFrame(ctx, W, H)

    // 4. Optional Belly Band
    drawBellyBand(ctx, W, H)

    // 5. Vermilion Seal
    const sealCoords =
      state.sealPos === 'bottom-left'
        ? { x: 148, y: H - 150 }
        : state.sealPos === 'bottom-right'
          ? { x: W - 148, y: H - 150 }
          : state.sealPos === 'top-right'
            ? { x: W - 148, y: 150 }
            : autoSealPos
    drawSeal(ctx, sealCoords.x, sealCoords.y)

    ctx.restore()
  }

  function scheduleRender() {
    if (!renderFrame) renderFrame = requestAnimationFrame(renderCover)
  }

  /* ---------- Saved User Presets ---------- */
  function readPresets() {
    try {
      const arr = JSON.parse(localStorage.getItem(PRESET_STORAGE_KEY) || '[]')
      return Array.isArray(arr) ? arr.filter((x) => x && typeof x.name === 'string' && x.state) : []
    } catch {
      return []
    }
  }

  function writePresets(arr) {
    localStorage.setItem(PRESET_STORAGE_KEY, JSON.stringify(arr))
  }

  function renderPresetList() {
    const list = $('cs-preset-list')
    if (!list) return
    const items = readPresets()
    list.replaceChildren()
    if (!items.length) {
      const empty = document.createElement('small')
      empty.style.color = 'var(--ink-3)'
      empty.textContent = '暂无已保存的封面预设方案'
      list.append(empty)
      return
    }
    items.forEach((item, idx) => {
      const row = document.createElement('div')
      row.className = 'cs-preset-item'
      const name = document.createElement('span')
      name.className = 'cs-preset-name'
      name.textContent = item.name
      const acts = document.createElement('div')
      acts.className = 'cs-preset-actions'
      const applyBtn = document.createElement('button')
      applyBtn.type = 'button'
      applyBtn.textContent = '套用'
      applyBtn.onclick = () => {
        const keepText = {
          title: state.title,
          subtitle: state.subtitle,
          author: state.author,
          imagePath: state.imagePath,
        }
        state = { ...defaultState(), ...item.state, ...keepText }
        syncControlsFromState()
        scheduleRender()
        status('已套用封面预设 · ' + item.name)
      }
      const delBtn = document.createElement('button')
      delBtn.type = 'button'
      delBtn.className = 'btn-danger'
      delBtn.textContent = '删'
      delBtn.onclick = () => {
        const next = readPresets()
        next.splice(idx, 1)
        writePresets(next)
        renderPresetList()
      }
      acts.append(applyBtn, delBtn)
      row.append(name, acts)
      list.append(row)
    })
  }

  /* ---------- Build Studio DOM ---------- */
  function buildStudioUI() {
    if (built) return
    built = true
    host.innerHTML = `
      <div class="cs-topbar">
        <div class="cs-topbar-left">
          <button type="button" id="cs-back" title="返回正文编辑 (Esc)">
            <svg class="ic" viewBox="0 0 16 16" aria-hidden="true"><path d="M10 3.5L5.5 8 10 12.5"/></svg>
            <span>返回编辑</span>
          </button>
          <span class="divider" aria-hidden="true"></span>
          <span class="cs-title-group">
            <span>封面设计工作台</span>
            <span class="lang-chip" id="cs-ratio-badge">2:3 · 1200×1800</span>
          </span>
        </div>
        <div class="cs-topbar-center">
          <button type="button" id="cs-random" title="一键随机搭配版式、配色与字体找灵感">
            <svg class="ic" viewBox="0 0 16 16" aria-hidden="true"><rect x="2.2" y="2.2" width="11.6" height="11.6" rx="2.6"/><circle cx="5.5" cy="5.5" r="0.95" fill="currentColor" stroke="none"/><circle cx="10.5" cy="5.5" r="0.95" fill="currentColor" stroke="none"/><circle cx="8" cy="8" r="0.95" fill="currentColor" stroke="none"/><circle cx="5.5" cy="10.5" r="0.95" fill="currentColor" stroke="none"/><circle cx="10.5" cy="10.5" r="0.95" fill="currentColor" stroke="none"/></svg>
            <span>随机灵感</span>
          </button>
          <select id="cs-ratio" class="cs-size-select" aria-label="封面比例" title="封面画幅比例"></select>
          <select id="cs-quality" class="cs-size-select" aria-label="输出清晰度" title="输出清晰度">
            <option value="standard" selected>标准</option>
            <option value="hd">高清</option>
            <option value="uhd">超清</option>
          </select>
          <div class="cs-custom-dims" id="cs-custom-dims" hidden>
            <input type="number" id="cs-custom-w" class="cs-dim-input" min="400" max="4000" step="10" aria-label="封面宽度（像素）" title="自定义宽度（400–4000 px）" />
            <span class="cs-dim-sep">×</span>
            <input type="number" id="cs-custom-h" class="cs-dim-input" min="400" max="4000" step="10" aria-label="封面高度（像素）" title="自定义高度（400–4000 px）" />
            <button type="button" id="cs-swap-dims" class="cs-swap-btn" title="互换宽高（横竖切换）">⇄</button>
          </div>
        </div>
        <div class="cs-topbar-right">
          <button type="button" id="cs-export-png" title="将封面导出为独立 PNG 图片">导出 PNG</button>
          <button type="button" id="cs-export-jpg" title="将封面导出为独立 JPEG 图片">导出 JPG</button>
          <button type="button" id="cs-apply-cover" class="primary" title="保存封面图片文件并设为当前电子书封面">应用为本书封面</button>
        </div>
      </div>

      <div class="cs-body">
        <div class="cs-stage-pane">
          <div class="cs-stage-bar">
            <div class="seg-group" id="cs-mockup-mode" role="group" aria-label="预览效果">
              <button type="button" data-mockup="3d" class="active">实体书效果</button>
              <button type="button" data-mockup="flat">平面画布</button>
            </div>
            <span class="cs-stage-hint" id="cs-stage-hint">支持拖入图片 · 添加图片后可在画布拖拽平移 / 滚轮缩放</span>
          </div>
          <div class="cs-canvas-wrap" id="cs-canvas-wrap">
            <div class="cs-book-frame mockup-3d" id="cs-book-frame">
              <canvas id="cs-canvas" width="1200" height="1800"></canvas>
            </div>
          </div>
        </div>

        <aside class="cs-inspector" aria-label="封面设计属性面板">
          <div class="cs-tabs" id="cs-tabs" role="tablist">
            <button type="button" data-tab="template" class="active" role="tab">版式与配色</button>
            <button type="button" data-tab="text" role="tab">文案与字体</button>
            <button type="button" data-tab="image" role="tab">自定义图片</button>
            <button type="button" data-tab="decor" role="tab">装饰与预设</button>
          </div>

          <div class="cs-panels">
            <!-- TAB 1: Template & Palette -->
            <div class="cs-panel" data-panel="template">
              <div class="cs-section">
                <div class="cs-section-head">
                  <span class="cs-section-title">排版风格模板（纯文字 / 图文通用）</span>
                </div>
                <div class="cs-tpl-grid" id="cs-tpl-grid"></div>
              </div>

              <div class="cs-section">
                <div class="cs-section-head">
                  <span class="cs-section-title">出版级配色方案</span>
                </div>
                <div class="cs-palette-grid" id="cs-palette-grid"></div>
                <div class="cs-field">
                  <span class="cs-field-label">背景填充方式</span>
                  <div class="cs-seg" id="cs-bg-mode">
                    <button type="button" data-val="solid">纯色</button>
                    <button type="button" data-val="gradient" class="active">线性渐变</button>
                    <button type="button" data-val="radial">径向光晕</button>
                  </div>
                </div>
                <div class="cs-color-grid">
                  <label class="cs-color-item"><span>背景主色</span><input type="color" id="cs-bg" /></label>
                  <label class="cs-color-item"><span>渐变副色</span><input type="color" id="cs-bg2" /></label>
                  <label class="cs-color-item"><span>主文字色</span><input type="color" id="cs-text" /></label>
                  <label class="cs-color-item"><span>辅助字色</span><input type="color" id="cs-subtext" /></label>
                  <label class="cs-color-item"><span>强调点缀</span><input type="color" id="cs-accent" /></label>
                  <label class="cs-color-item"><span>腰封/块色</span><input type="color" id="cs-bandBg" /></label>
                </div>
              </div>

              <div class="cs-section">
                <div class="cs-section-head">
                  <span class="cs-section-title">纸张肌理与材质</span>
                </div>
                <div class="cs-grid-2">
                  <label class="cs-field">
                    <span class="cs-field-label">材质纹理</span>
                    <select id="cs-texture">
                      <option value="none">无纹理（平滑）</option>
                      <option value="xuan">宣纸纤维</option>
                      <option value="linen">细布精装</option>
                      <option value="grain">胶片颗粒</option>
                      <option value="grid">建筑细格</option>
                      <option value="dots">点阵画布</option>
                    </select>
                  </label>
                  <label class="cs-field">
                    <span class="cs-field-label"><span>纹理浓度</span><span class="cs-field-val" id="cs-val-textureAlpha"></span></span>
                    <input type="range" class="cs-range" id="cs-textureAlpha" min="0" max="100" step="2" />
                  </label>
                </div>
              </div>
            </div>

            <!-- TAB 2: Text & Typography -->
            <div class="cs-panel" data-panel="text" hidden>
              <div class="cs-section">
                <div class="cs-section-head">
                  <span class="cs-section-title">封面文案</span>
                  <button type="button" id="cs-sync-book" class="btn-link" title="从当前工程同步书名与作者">同步书名/作者</button>
                </div>
                <label class="cs-field">
                  <span class="cs-field-label">主书名（支持回车换行）</span>
                  <textarea id="cs-title" rows="2" placeholder="输入书名…"></textarea>
                </label>
                <label class="cs-field">
                  <span class="cs-field-label">副标题 / 导语</span>
                  <input type="text" id="cs-subtitle" placeholder="留空则不显示" />
                </label>
                <div class="cs-grid-2">
                  <label class="cs-field">
                    <span class="cs-field-label">作者</span>
                    <input type="text" id="cs-author" placeholder="作者署名" />
                  </label>
                  <label class="cs-field">
                    <span class="cs-field-label">丛书 / 卷标</span>
                    <input type="text" id="cs-series" placeholder="例如 VOL.01" />
                  </label>
                </div>
                <label class="cs-field">
                  <span class="cs-field-label">出版社 / 底部落款</span>
                  <input type="text" id="cs-publisher" placeholder="留空则不显示" />
                </label>
              </div>

              <div class="cs-section">
                <div class="cs-section-head">
                  <span class="cs-section-title">字体搭配</span>
                  <button type="button" id="cs-import-font" class="btn-link" title="导入本机 .ttf / .otf / .woff2 字体文件">+ 导入本机字体</button>
                </div>
                <label class="cs-field">
                  <span class="cs-field-label">主标题字体</span>
                  <select id="cs-titleFont"></select>
                </label>
                <label class="cs-field">
                  <span class="cs-field-label">辅助信息字体（副标题 / 作者 / 落款）</span>
                  <select id="cs-subFont"></select>
                </label>
                <div class="cs-grid-2">
                  <div class="cs-field">
                    <span class="cs-field-label">文字方向</span>
                    <div class="cs-seg" id="cs-direction">
                      <button type="button" data-val="auto" class="active">自动</button>
                      <button type="button" data-val="horizontal">横排</button>
                      <button type="button" data-val="vertical">竖排</button>
                    </div>
                  </div>
                  <div class="cs-field">
                    <span class="cs-field-label">横排对齐</span>
                    <div class="cs-seg" id="cs-align">
                      <button type="button" data-val="auto" class="active">自动</button>
                      <button type="button" data-val="left">左</button>
                      <button type="button" data-val="center">中</button>
                      <button type="button" data-val="right">右</button>
                    </div>
                  </div>
                </div>
              </div>

              <div class="cs-section">
                <div class="cs-section-head">
                  <span class="cs-section-title">字号、间距与质感</span>
                </div>
                <div class="cs-grid-2">
                  <label class="cs-field">
                    <span class="cs-field-label"><span>主标题字号</span><span class="cs-field-val" id="cs-val-titleSize"></span></span>
                    <input type="range" class="cs-range" id="cs-titleSize" min="48" max="220" step="2" />
                  </label>
                  <label class="cs-field">
                    <span class="cs-field-label"><span>副标题字号</span><span class="cs-field-val" id="cs-val-subSize"></span></span>
                    <input type="range" class="cs-range" id="cs-subSize" min="18" max="64" step="1" />
                  </label>
                  <label class="cs-field">
                    <span class="cs-field-label"><span>字间距</span><span class="cs-field-val" id="cs-val-letterSpacing"></span></span>
                    <input type="range" class="cs-range" id="cs-letterSpacing" min="-4" max="42" step="1" />
                  </label>
                  <label class="cs-field">
                    <span class="cs-field-label"><span>行高</span><span class="cs-field-val" id="cs-val-lineHeight"></span></span>
                    <input type="range" class="cs-range" id="cs-lineHeight" min="0.95" max="1.8" step="0.02" />
                  </label>
                  <label class="cs-field">
                    <span class="cs-field-label"><span>水平偏移</span><span class="cs-field-val" id="cs-val-offsetX"></span></span>
                    <input type="range" class="cs-range" id="cs-offsetX" min="-60" max="60" step="1" />
                  </label>
                  <label class="cs-field">
                    <span class="cs-field-label"><span>垂直偏移</span><span class="cs-field-val" id="cs-val-offsetY"></span></span>
                    <input type="range" class="cs-range" id="cs-offsetY" min="-60" max="60" step="1" />
                  </label>
                </div>
                <div class="cs-grid-2">
                  <label class="cs-field">
                    <span class="cs-field-label">标题字重</span>
                    <select id="cs-titleWeight">
                      <option value="300">细体 (300)</option>
                      <option value="400">常规 (400)</option>
                      <option value="600">半粗 (600)</option>
                      <option value="700">粗体 (700)</option>
                      <option value="900">特粗 (900)</option>
                    </select>
                  </label>
                  <label class="cs-field">
                    <span class="cs-field-label">标题特效</span>
                    <select id="cs-textEffect">
                      <option value="none">无特效（纯印）</option>
                      <option value="shadow">柔和浮影</option>
                      <option value="outline">精致描边</option>
                      <option value="gold">烫金质感</option>
                    </select>
                  </label>
                </div>
              </div>
            </div>

            <!-- TAB 3: Image & Framing -->
            <div class="cs-panel" data-panel="image" hidden>
              <div class="cs-section">
                <div class="cs-section-head">
                  <span class="cs-section-title">封面图片（留空即为纯文字封面）</span>
                </div>
                <div class="cs-inline-btns">
                  <button type="button" id="cs-pick-image" class="btn-accent-soft">选择本地图片…</button>
                  <button type="button" id="cs-clear-image" class="btn-danger">移除图片</button>
                </div>
                <div class="cs-img-status">
                  <span class="cs-img-name" id="cs-img-name">当前为纯文字封面</span>
                  <button type="button" id="cs-reset-img-pos" class="btn-link">重置构图</button>
                </div>
                <div class="cs-field" id="cs-gallery-wrap" hidden>
                  <span class="cs-field-label">从当前素材目录快速选取</span>
                  <div class="cs-gallery-strip" id="cs-gallery-strip"></div>
                </div>
              </div>

              <div class="cs-section">
                <div class="cs-section-head">
                  <span class="cs-section-title">图片构图与裁剪</span>
                </div>
                <label class="cs-field">
                  <span class="cs-field-label">图片显示模式</span>
                  <select id="cs-imageFit">
                    <option value="auto">自动跟随模板构图</option>
                    <option value="full">全幅满屏铺满</option>
                    <option value="card">居中方框嵌图</option>
                    <option value="arch">古典拱门视窗</option>
                    <option value="circle">圆形视窗</option>
                    <option value="top">上半幅铺满</option>
                    <option value="bottom">下半幅铺满</option>
                  </select>
                </label>
                <div class="cs-grid-2">
                  <label class="cs-field">
                    <span class="cs-field-label"><span>缩放</span><span class="cs-field-val" id="cs-val-imgScale"></span></span>
                    <input type="range" class="cs-range" id="cs-imgScale" min="50" max="250" step="2" />
                  </label>
                  <label class="cs-field">
                    <span class="cs-field-label"><span>画框圆角</span><span class="cs-field-val" id="cs-val-imgRadius"></span></span>
                    <input type="range" class="cs-range" id="cs-imgRadius" min="0" max="80" step="2" />
                  </label>
                  <label class="cs-field">
                    <span class="cs-field-label"><span>水平平移 X</span><span class="cs-field-val" id="cs-val-imgX"></span></span>
                    <input type="range" class="cs-range" id="cs-imgX" min="-100" max="100" step="1" />
                  </label>
                  <label class="cs-field">
                    <span class="cs-field-label"><span>垂直平移 Y</span><span class="cs-field-val" id="cs-val-imgY"></span></span>
                    <input type="range" class="cs-range" id="cs-imgY" min="-100" max="100" step="1" />
                  </label>
                </div>
              </div>

              <div class="cs-section">
                <div class="cs-section-head">
                  <span class="cs-section-title">光影遮罩与滤镜（确保文字清晰可读）</span>
                </div>
                <div class="cs-grid-2">
                  <label class="cs-field">
                    <span class="cs-field-label">遮罩方向</span>
                    <select id="cs-overlayDir">
                      <option value="auto">跟随模板</option>
                      <option value="none">无遮罩</option>
                      <option value="bottom">底部渐变</option>
                      <option value="top">顶部渐变</option>
                      <option value="left">右侧柔白/纸感</option>
                      <option value="uniform">全幅压暗</option>
                      <option value="vignette">四周暗角</option>
                    </select>
                  </label>
                  <label class="cs-field">
                    <span class="cs-field-label"><span>遮罩强度</span><span class="cs-field-val" id="cs-val-overlayOpacity"></span></span>
                    <input type="range" class="cs-range" id="cs-overlayOpacity" min="0" max="85" step="1" />
                  </label>
                  <label class="cs-field">
                    <span class="cs-field-label">画面滤镜</span>
                    <select id="cs-imgFilter">
                      <option value="none">原图色彩</option>
                      <option value="bw">黑白胶片</option>
                      <option value="vintage">复古暖调</option>
                      <option value="airy">日系清透</option>
                      <option value="vivid">电影高对比</option>
                    </select>
                  </label>
                  <label class="cs-field">
                    <span class="cs-field-label"><span>背景虚化</span><span class="cs-field-val" id="cs-val-imgBlur"></span></span>
                    <input type="range" class="cs-range" id="cs-imgBlur" min="0" max="24" step="1" />
                  </label>
                </div>
              </div>
            </div>

            <!-- TAB 4: Decorations, Seal, Belly Band & Saved Presets -->
            <div class="cs-panel" data-panel="decor" hidden>
              <div class="cs-section">
                <div class="cs-section-head">
                  <span class="cs-section-title">东方印章</span>
                </div>
                <label class="cs-check-row">
                  <span>显示朱砂印章</span>
                  <input type="checkbox" id="cs-sealEnabled" />
                </label>
                <div class="cs-grid-2">
                  <label class="cs-field">
                    <span class="cs-field-label">印章文字（1–4字）</span>
                    <input type="text" id="cs-sealText" maxlength="4" placeholder="墨" />
                  </label>
                  <label class="cs-field">
                    <span class="cs-field-label">印章样式</span>
                    <select id="cs-sealStyle">
                      <option value="solid">朱文满底方印</option>
                      <option value="outline">白文细框方印</option>
                      <option value="circle">圆形闲章</option>
                    </select>
                  </label>
                  <label class="cs-field">
                    <span class="cs-field-label">印章位置</span>
                    <select id="cs-sealPos">
                      <option value="auto">跟随模板</option>
                      <option value="bottom-right">右下角</option>
                      <option value="bottom-left">左下角</option>
                      <option value="top-right">右上角</option>
                    </select>
                  </label>
                  <label class="cs-color-item"><span>印泥颜色</span><input type="color" id="cs-sealColor" /></label>
                </div>
              </div>

              <div class="cs-section">
                <div class="cs-section-head">
                  <span class="cs-section-title">装帧边框与纯文字插画图形</span>
                </div>
                <div class="cs-grid-2">
                  <label class="cs-field">
                    <span class="cs-field-label">装帧边框</span>
                    <select id="cs-frame">
                      <option value="none">无边框</option>
                      <option value="thin">极细单框</option>
                      <option value="double">典藏双框</option>
                      <option value="brackets">画册角标</option>
                      <option value="topbar">上下色条</option>
                      <option value="spine">精装书脊压痕</option>
                    </select>
                  </label>
                  <label class="cs-field">
                    <span class="cs-field-label">纯文字背景图形</span>
                    <select id="cs-motif">
                      <option value="none">纯净无图形</option>
                      <option value="mountain">东方远山</option>
                      <option value="watermark">超大首字水印</option>
                      <option value="rings">同心圆环</option>
                      <option value="sun">落日横线</option>
                      <option value="orbits">星轨线条</option>
                      <option value="blocks">瑞士色块</option>
                    </select>
                  </label>
                </div>
              </div>

              <div class="cs-section">
                <div class="cs-section-head">
                  <span class="cs-section-title">腰封层（Belly Band）</span>
                </div>
                <label class="cs-check-row">
                  <span>启用腰封层</span>
                  <input type="checkbox" id="cs-bandEnabled" />
                </label>
                <label class="cs-field">
                  <span class="cs-field-label">腰封推荐语 / 文案</span>
                  <input type="text" id="cs-bandText" placeholder="例如：年度文学推荐 · 精装修订典藏本" />
                </label>
                <div class="cs-grid-2">
                  <label class="cs-field">
                    <span class="cs-field-label">腰封材质</span>
                    <select id="cs-bandStyle">
                      <option value="solid">实体彩色纸带</option>
                      <option value="vellum">半透明硫酸纸</option>
                    </select>
                  </label>
                  <label class="cs-color-item"><span>腰封字色</span><input type="color" id="cs-bandTextColor" /></label>
                  <label class="cs-field">
                    <span class="cs-field-label"><span>纵向位置</span><span class="cs-field-val" id="cs-val-bandY"></span></span>
                    <input type="range" class="cs-range" id="cs-bandY" min="52" max="82" step="1" />
                  </label>
                  <label class="cs-field">
                    <span class="cs-field-label"><span>腰封高度</span><span class="cs-field-val" id="cs-val-bandHeight"></span></span>
                    <input type="range" class="cs-range" id="cs-bandHeight" min="11" max="28" step="1" />
                  </label>
                </div>
              </div>

              <div class="cs-section">
                <div class="cs-section-head">
                  <span class="cs-section-title">我的封面模板方案</span>
                  <button type="button" id="cs-save-preset" class="btn-link">+ 保存当前样式</button>
                </div>
                <div class="cs-preset-list" id="cs-preset-list"></div>
              </div>
            </div>
          </div>
        </aside>
      </div>
    `

    // Populate templates
    const tplGrid = $('cs-tpl-grid')
    TEMPLATES.forEach((tpl) => {
      const btn = document.createElement('button')
      btn.type = 'button'
      btn.className = 'cs-tpl-card'
      btn.dataset.tpl = tpl.id
      btn.innerHTML = `<span class="cs-tpl-thumb">${tpl.svg}</span><span class="cs-tpl-meta"><span class="cs-tpl-name">${esc(tpl.name)}</span><span class="cs-tpl-desc">${esc(tpl.desc)}</span></span>`
      btn.onclick = () => applyTemplate(tpl.id)
      tplGrid.append(btn)
    })

    // Populate palettes
    const palGrid = $('cs-palette-grid')
    PALETTES.forEach((pal) => {
      const btn = document.createElement('button')
      btn.type = 'button'
      btn.className = 'cs-palette-btn'
      btn.dataset.pal = pal.id
      btn.innerHTML = `<span class="cs-swatch-pair" style="background:${pal.bg}"><span class="cs-swatch-accent" style="background:${pal.accent}"></span></span><span>${esc(pal.name)}</span>`
      btn.onclick = () => applyPalette(pal.id)
      palGrid.append(btn)
    })

    // Populate aspect ratio selector
    const ratioSel = $('cs-ratio')
    ASPECT_RATIOS.forEach((r) => {
      ratioSel.add(new Option(r.label, r.id))
    })

    populateFontSelects()
    bindStudioEvents()
    renderPresetList()
  }

  function populateFontSelects() {
    for (const id of ['cs-titleFont', 'cs-subFont']) {
      const sel = $(id)
      if (!sel) continue
      const current = sel.value
      sel.replaceChildren()
      for (const f of [...FONTS, ...customFonts]) {
        sel.add(new Option(f.name, f.id))
      }
      if (current) sel.value = current
    }
  }

  function applyTemplate(id) {
    const tpl = TEMPLATES.find((t) => t.id === id)
    if (!tpl) return
    state.template = id
    const d = tpl.defaults
    if (d.palette) applyPalette(d.palette, false)
    state.titleFont = d.titleFont
    state.subFont = d.subFont
    state.direction = 'auto'
    state.align = 'auto'
    state.texture = d.texture
    state.sealEnabled = d.sealEnabled
    state.frame = d.frame
    state.bandEnabled = d.bandEnabled
    state.motif = d.motif
    state.overlayDir = 'auto'
    state.offsetX = 0
    state.offsetY = 0
    syncControlsFromState()
    scheduleRender()
  }

  function applyPalette(id, redraw = true) {
    const p = PALETTES.find((item) => item.id === id)
    if (!p) return
    state.bg = p.bg
    state.bg2 = p.bg2
    state.accent = p.accent
    state.text = p.text
    state.subtext = p.subtext
    state.bandBg = p.bandBg
    state.bandTextColor = p.bandText
    if (redraw) {
      syncControlsFromState()
      scheduleRender()
    }
  }

  function refreshGalleryStrip() {
    const wrap = $('cs-gallery-wrap')
    const strip = $('cs-gallery-strip')
    if (!wrap || !strip) return
    const list = Array.isArray(paths) ? paths.slice(0, 40) : []
    wrap.hidden = !list.length
    strip.replaceChildren()
    for (const p of list) {
      const btn = document.createElement('button')
      btn.type = 'button'
      btn.className = 'cs-gallery-pick' + (state.imagePath === p ? ' active' : '')
      btn.title = base(p)
      const img = document.createElement('img')
      img.loading = 'lazy'
      img.decoding = 'async'
      img.alt = base(p)
      img.src = imageURL(p, 'thumb')
      btn.append(img)
      btn.onclick = () => {
        dragDataUrl = ''
        state.imagePath = p
        state.imgX = 0
        state.imgY = 0
        state.imgScale = 100
        loadCoverImage(p)
        syncControlsFromState()
        refreshGalleryStrip()
      }
      strip.append(btn)
    }
  }

  function fitCanvasFrame() {
    const wrap = $('cs-canvas-wrap')
    const frame = $('cs-book-frame')
    if (!wrap || !frame) return
    const availW = Math.max(220, Math.min(wrap.clientWidth - 64, 720))
    const availH = Math.max(220, wrap.clientHeight - 48)
    const cw = Math.max(1, state.width || 1200)
    const ch = Math.max(1, state.height || 1800)
    const s = Math.min(availW / cw, availH / ch)
    frame.style.setProperty('--cs-box-w', Math.max(120, Math.round(cw * s)) + 'px')
    frame.style.setProperty('--cs-box-h', Math.max(120, Math.round(ch * s)) + 'px')
  }

  function syncControlsFromState() {
    const setVal = (id, v) => {
      const el = $(id)
      if (!el) return
      if (el.type === 'checkbox') el.checked = !!v
      else el.value = v ?? ''
    }
    setVal('cs-ratio', state.ratio || '2:3')
    setVal('cs-quality', state.quality || 'standard')
    const isCustomRatio = state.ratio === 'custom'
    if ($('cs-quality')) $('cs-quality').hidden = isCustomRatio
    if ($('cs-custom-dims')) $('cs-custom-dims').hidden = !isCustomRatio
    if ($('cs-custom-w') && document.activeElement !== $('cs-custom-w')) $('cs-custom-w').value = state.width
    if ($('cs-custom-h') && document.activeElement !== $('cs-custom-h')) $('cs-custom-h').value = state.height
    if ($('cs-ratio-badge')) $('cs-ratio-badge').textContent = formatRatioTag(state.width, state.height, state.ratio)
    fitCanvasFrame()
    setVal('cs-bg', state.bg)
    setVal('cs-bg2', state.bg2)
    setVal('cs-text', state.text)
    setVal('cs-subtext', state.subtext)
    setVal('cs-accent', state.accent)
    setVal('cs-bandBg', state.bandBg)
    setVal('cs-bandTextColor', state.bandTextColor)
    setVal('cs-texture', state.texture)
    setVal('cs-textureAlpha', state.textureAlpha)
    setVal('cs-title', state.title)
    setVal('cs-subtitle', state.subtitle)
    setVal('cs-author', state.author)
    setVal('cs-series', state.series)
    setVal('cs-publisher', state.publisher)
    setVal('cs-titleFont', state.titleFont)
    setVal('cs-subFont', state.subFont)
    setVal('cs-titleSize', state.titleSize)
    setVal('cs-subSize', state.subSize)
    setVal('cs-letterSpacing', state.letterSpacing)
    setVal('cs-lineHeight', state.lineHeight)
    setVal('cs-titleWeight', String(state.titleWeight))
    setVal('cs-offsetX', state.offsetX)
    setVal('cs-offsetY', state.offsetY)
    setVal('cs-textEffect', state.textEffect)
    setVal('cs-imageFit', state.imageFit)
    setVal('cs-imgScale', state.imgScale)
    setVal('cs-imgRadius', state.imgRadius)
    setVal('cs-imgX', state.imgX)
    setVal('cs-imgY', state.imgY)
    setVal('cs-overlayDir', state.overlayDir)
    setVal('cs-overlayOpacity', state.overlayOpacity)
    setVal('cs-imgFilter', state.imgFilter)
    setVal('cs-imgBlur', state.imgBlur)
    setVal('cs-sealEnabled', state.sealEnabled)
    setVal('cs-sealText', state.sealText)
    setVal('cs-sealStyle', state.sealStyle)
    setVal('cs-sealPos', state.sealPos)
    setVal('cs-sealColor', state.sealColor)
    setVal('cs-frame', state.frame)
    setVal('cs-motif', state.motif)
    setVal('cs-bandEnabled', state.bandEnabled)
    setVal('cs-bandText', state.bandText)
    setVal('cs-bandStyle', state.bandStyle)
    setVal('cs-bandY', state.bandY)
    setVal('cs-bandHeight', state.bandHeight)

    const valMap = {
      textureAlpha: state.textureAlpha + '%',
      titleSize: state.titleSize + ' px',
      subSize: state.subSize + ' px',
      letterSpacing: state.letterSpacing + ' px',
      lineHeight: Number(state.lineHeight).toFixed(2),
      offsetX: state.offsetX + '%',
      offsetY: state.offsetY + '%',
      imgScale: state.imgScale + '%',
      imgRadius: state.imgRadius + ' px',
      imgX: state.imgX + '%',
      imgY: state.imgY + '%',
      overlayOpacity: state.overlayOpacity + '%',
      imgBlur: state.imgBlur + ' px',
      bandY: state.bandY + '%',
      bandHeight: state.bandHeight + '%',
    }
    for (const [k, txt] of Object.entries(valMap)) {
      const el = $('cs-val-' + k)
      if (el) el.textContent = txt
    }

    host.querySelectorAll('#cs-tpl-grid .cs-tpl-card').forEach((b) => {
      b.classList.toggle('active', b.dataset.tpl === state.template)
    })
    host.querySelectorAll('#cs-palette-grid .cs-palette-btn').forEach((b) => {
      const p = PALETTES.find((x) => x.id === b.dataset.pal)
      b.classList.toggle('active', !!p && p.bg.toLowerCase() === state.bg.toLowerCase() && p.accent.toLowerCase() === state.accent.toLowerCase())
    })
    for (const [segId, key] of [
      ['cs-bg-mode', 'bgMode'],
      ['cs-direction', 'direction'],
      ['cs-align', 'align'],
    ]) {
      host.querySelectorAll(`#${segId} button`).forEach((b) => {
        b.classList.toggle('active', b.dataset.val === state[key])
      })
    }

    const frame = $('cs-book-frame')
    if (frame) frame.classList.toggle('mockup-3d', !!state.mockup3d)
    host.querySelectorAll('#cs-mockup-mode button').forEach((b) => {
      b.classList.toggle('active', (b.dataset.mockup === '3d') === !!state.mockup3d)
    })

    const imgName = $('cs-img-name')
    if (imgName) {
      imgName.textContent = dragDataUrl
        ? '已拖入自定义图片'
        : state.imagePath
          ? base(state.imagePath)
          : '当前为纯文字封面'
    }
    const canvas = $('cs-canvas')
    if (canvas) canvas.classList.toggle('can-pan', !!(state.imagePath || dragDataUrl))
  }

  function bindStudioEvents() {
    $('cs-back').onclick = () => closeStudio()

    // Tabs
    $('cs-tabs').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-tab]')
      if (!btn) return
      activeTab = btn.dataset.tab
      host.querySelectorAll('#cs-tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === activeTab))
      host.querySelectorAll('.cs-panel').forEach((p) => {
        p.hidden = p.dataset.panel !== activeTab
      })
      if (activeTab === 'image') refreshGalleryStrip()
    })

    // 3D Mockup toggle
    $('cs-mockup-mode').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-mockup]')
      if (!btn) return
      state.mockup3d = btn.dataset.mockup === '3d'
      syncControlsFromState()
    })

    // Aspect Ratio & Quality / Custom Dimensions
    const applyRatioDims = () => {
      const preset = ASPECT_RATIOS.find((r) => r.id === state.ratio)
      if (preset && preset.sizes) {
        const pair = preset.sizes[state.quality] || preset.sizes.standard
        state.width = pair[0]
        state.height = pair[1]
      }
      syncControlsFromState()
      renderCover()
    }
    $('cs-ratio').onchange = (e) => {
      state.ratio = e.target.value
      applyRatioDims()
    }
    $('cs-quality').onchange = (e) => {
      state.quality = e.target.value
      applyRatioDims()
    }
    const clampDim = (v, fallback) => {
      const n = Math.round(Number(v))
      if (!Number.isFinite(n) || n <= 0) return fallback
      return Math.max(400, Math.min(4000, n))
    }
    const commitCustomDims = () => {
      state.ratio = 'custom'
      state.width = clampDim($('cs-custom-w').value, state.width)
      state.height = clampDim($('cs-custom-h').value, state.height)
      syncControlsFromState()
      renderCover()
    }
    $('cs-custom-w').addEventListener('change', commitCustomDims)
    $('cs-custom-h').addEventListener('change', commitCustomDims)
    $('cs-swap-dims').onclick = () => {
      const prevW = state.width
      state.width = state.height
      state.height = prevW
      state.ratio = 'custom'
      syncControlsFromState()
      renderCover()
    }

    // Random inspiration button
    $('cs-random').onclick = () => {
      const tpl = TEMPLATES[Math.floor(Math.random() * TEMPLATES.length)]
      const pal = PALETTES[Math.floor(Math.random() * PALETTES.length)]
      const f1 = FONTS[Math.floor(Math.random() * FONTS.length)]
      const motifs = ['none', 'mountain', 'watermark', 'rings', 'sun', 'orbits', 'blocks']
      applyTemplate(tpl.id)
      applyPalette(pal.id, false)
      state.titleFont = f1.id
      state.motif = motifs[Math.floor(Math.random() * motifs.length)]
      syncControlsFromState()
      scheduleRender()
      status(`已随机生成方案 · ${tpl.name} / ${pal.name}`)
    }

    // Sync book title & author
    $('cs-sync-book').onclick = () => {
      state.title = book.title || '未命名作品'
      state.author = book.author || ''
      if (state.title) state.sealText = Array.from(state.title.replace(/\s+/g, ''))[0] || '墨'
      syncControlsFromState()
      scheduleRender()
      status('已同步当前工程书名与作者')
    }

    // Import local custom font (.ttf/.otf/.woff/.woff2)
    $('cs-import-font').onclick = () =>
      run(async () => {
        const res = await studioAPI.importFont()
        if (!res) return
        const fontFamilyName = 'MoyeUserFont_' + Date.now()
        const raw = Uint8Array.from(atob(res.base64), (c) => c.charCodeAt(0))
        const face = new FontFace(fontFamilyName, raw.buffer)
        await face.load()
        document.fonts.add(face)
        const id = 'custom-' + Date.now()
        customFonts.push({
          id,
          name: '本地 · ' + res.name,
          family: `"${fontFamilyName}", "Songti SC", sans-serif`,
        })
        populateFontSelects()
        state.titleFont = id
        syncControlsFromState()
        scheduleRender()
        status('已导入字体 · ' + res.name)
      })

    // Segmented controls
    for (const [segId, key] of [
      ['cs-bg-mode', 'bgMode'],
      ['cs-direction', 'direction'],
      ['cs-align', 'align'],
    ]) {
      $(segId).addEventListener('click', (e) => {
        const btn = e.target.closest('button[data-val]')
        if (!btn) return
        state[key] = btn.dataset.val
        syncControlsFromState()
        scheduleRender()
      })
    }

    // Generic input/range/select/checkbox bindings
    const bindings = [
      ['cs-bg', 'bg', 'str'],
      ['cs-bg2', 'bg2', 'str'],
      ['cs-text', 'text', 'str'],
      ['cs-subtext', 'subtext', 'str'],
      ['cs-accent', 'accent', 'str'],
      ['cs-bandBg', 'bandBg', 'str'],
      ['cs-bandTextColor', 'bandTextColor', 'str'],
      ['cs-texture', 'texture', 'str'],
      ['cs-textureAlpha', 'textureAlpha', 'num'],
      ['cs-title', 'title', 'str'],
      ['cs-subtitle', 'subtitle', 'str'],
      ['cs-author', 'author', 'str'],
      ['cs-series', 'series', 'str'],
      ['cs-publisher', 'publisher', 'str'],
      ['cs-titleFont', 'titleFont', 'str'],
      ['cs-subFont', 'subFont', 'str'],
      ['cs-titleSize', 'titleSize', 'num'],
      ['cs-subSize', 'subSize', 'num'],
      ['cs-letterSpacing', 'letterSpacing', 'num'],
      ['cs-lineHeight', 'lineHeight', 'num'],
      ['cs-titleWeight', 'titleWeight', 'num'],
      ['cs-offsetX', 'offsetX', 'num'],
      ['cs-offsetY', 'offsetY', 'num'],
      ['cs-textEffect', 'textEffect', 'str'],
      ['cs-imageFit', 'imageFit', 'str'],
      ['cs-imgScale', 'imgScale', 'num'],
      ['cs-imgRadius', 'imgRadius', 'num'],
      ['cs-imgX', 'imgX', 'num'],
      ['cs-imgY', 'imgY', 'num'],
      ['cs-overlayDir', 'overlayDir', 'str'],
      ['cs-overlayOpacity', 'overlayOpacity', 'num'],
      ['cs-imgFilter', 'imgFilter', 'str'],
      ['cs-imgBlur', 'imgBlur', 'num'],
      ['cs-sealEnabled', 'sealEnabled', 'bool'],
      ['cs-sealText', 'sealText', 'str'],
      ['cs-sealStyle', 'sealStyle', 'str'],
      ['cs-sealPos', 'sealPos', 'str'],
      ['cs-sealColor', 'sealColor', 'str'],
      ['cs-frame', 'frame', 'str'],
      ['cs-motif', 'motif', 'str'],
      ['cs-bandEnabled', 'bandEnabled', 'bool'],
      ['cs-bandText', 'bandText', 'str'],
      ['cs-bandStyle', 'bandStyle', 'str'],
      ['cs-bandY', 'bandY', 'num'],
      ['cs-bandHeight', 'bandHeight', 'num'],
    ]
    for (const [id, key, type] of bindings) {
      const el = $(id)
      if (!el) continue
      const ev = type === 'bool' || el.tagName === 'SELECT' ? 'change' : 'input'
      el.addEventListener(ev, () => {
        state[key] = type === 'bool' ? el.checked : type === 'num' ? Number(el.value) : el.value
        syncControlsFromState()
        scheduleRender()
      })
    }

    // Image picker / clear / reset
    $('cs-pick-image').onclick = () =>
      run(async () => {
        const p = await studioAPI.image()
        if (!p) return
        dragDataUrl = ''
        state.imagePath = p
        state.imgX = 0
        state.imgY = 0
        state.imgScale = 100
        loadCoverImage(p)
        syncControlsFromState()
        refreshGalleryStrip()
        status('已载入封面图片 · ' + base(p))
      })

    $('cs-clear-image').onclick = () => {
      dragDataUrl = ''
      state.imagePath = ''
      loadCoverImage('')
      syncControlsFromState()
      refreshGalleryStrip()
      status('已切回纯文字封面')
    }

    $('cs-reset-img-pos').onclick = () => {
      state.imgScale = 100
      state.imgX = 0
      state.imgY = 0
      syncControlsFromState()
      scheduleRender()
    }

    // Direct canvas pan & wheel zoom for cover photo
    const canvas = $('cs-canvas')
    let panStart = null
    canvas.addEventListener('pointerdown', (e) => {
      if (!loadedImg) return
      canvas.setPointerCapture(e.pointerId)
      canvas.classList.add('panning')
      panStart = { x: e.clientX, y: e.clientY, ix: state.imgX, iy: state.imgY }
    })
    canvas.addEventListener('pointermove', (e) => {
      if (!panStart) return
      const rect = canvas.getBoundingClientRect()
      const dx = ((e.clientX - panStart.x) / Math.max(1, rect.width)) * 180
      const dy = ((e.clientY - panStart.y) / Math.max(1, rect.height)) * 180
      state.imgX = Math.max(-100, Math.min(100, Math.round(panStart.ix + dx)))
      state.imgY = Math.max(-100, Math.min(100, Math.round(panStart.iy + dy)))
      syncControlsFromState()
      scheduleRender()
    })
    const endPan = () => {
      panStart = null
      canvas.classList.remove('panning')
    }
    canvas.addEventListener('pointerup', endPan)
    canvas.addEventListener('pointercancel', endPan)
    canvas.addEventListener('wheel', (e) => {
      if (!loadedImg) return
      e.preventDefault()
      const delta = e.deltaY < 0 ? 6 : -6
      state.imgScale = Math.max(50, Math.min(250, state.imgScale + delta))
      syncControlsFromState()
      scheduleRender()
    }, { passive: false })

    // Drag & drop local image file directly onto canvas stage
    const wrap = $('cs-canvas-wrap')
    if (typeof ResizeObserver === 'function') {
      new ResizeObserver(() => {
        if (!host.hidden) fitCanvasFrame()
      }).observe(wrap)
    }
    wrap.addEventListener('dragover', (e) => {
      if (e.dataTransfer?.types?.includes('Files')) {
        e.preventDefault()
        wrap.classList.add('drag-over')
      }
    })
    wrap.addEventListener('dragleave', () => wrap.classList.remove('drag-over'))
    wrap.addEventListener('drop', (e) => {
      wrap.classList.remove('drag-over')
      const file = e.dataTransfer?.files?.[0]
      if (!file || !/^image\//i.test(file.type)) return
      e.preventDefault()
      const reader = new FileReader()
      reader.onload = () => {
        dragDataUrl = String(reader.result || '')
        state.imagePath = ''
        state.imgX = 0
        state.imgY = 0
        state.imgScale = 100
        loadCoverImage('', dragDataUrl)
        syncControlsFromState()
        status('已拖入自定义图片 · ' + file.name)
      }
      reader.readAsDataURL(file)
    })

    // Save custom preset
    $('cs-save-preset').onclick = () =>
      run(async () => {
        if (
          !(await modal(
            '保存封面样式预设',
            label('预设名称', field('cs-preset-name', TEMPLATES.find((t) => t.id === state.template)?.name || '自定义方案')),
            '保存预设',
          ))
        )
          return
        const name = $('cs-preset-name').value.trim()
        if (!name) return status('请输入预设名称')
        const list = readPresets()
        const snap = { ...state }
        delete snap.title
        delete snap.subtitle
        delete snap.author
        delete snap.imagePath
        const idx = list.findIndex((x) => x.name === name)
        if (idx >= 0) list[idx] = { name, state: snap }
        else list.push({ name, state: snap })
        writePresets(list)
        renderPresetList()
        status('已保存封面预设 · ' + name)
      })

    // Export standalone PNG / JPG
    const doExport = (format) =>
      run(async () => {
        renderCover()
        const mime = format === 'jpg' ? 'image/jpeg' : 'image/png'
        const dataUrl = $('cs-canvas').toDataURL(mime, format === 'jpg' ? 0.94 : undefined)
        const saved = await studioAPI.exportCoverImage(dataUrl, state.title || book.title || '图书封面', format)
        if (saved) status('已导出封面图片 · ' + saved)
      })
    $('cs-export-png').onclick = () => doExport('png')
    $('cs-export-jpg').onclick = () => doExport('jpg')

    // Apply directly as book cover & persist editable recipe in book.coverDesign
    $('cs-apply-cover').onclick = () =>
      run(async () => {
        renderCover()
        const dataUrl = $('cs-canvas').toDataURL('image/jpeg', 0.93)
        const savedPath = await studioAPI.saveCover(dataUrl, state.title || book.title || 'cover', book.id)
        if (!savedPath) return
        book.cover = savedPath
        book.coverDesign = { ...state }
        if (state.title && book.title === '未命名作品') {
          book.title = state.title.replace(/\s+/g, ' ').trim()
          $('bookname').textContent = book.title
        }
        mark()
        status('已保存并应用为本书封面 · ' + base(savedPath))
      })
  }

  function hydrateForCurrentBook() {
    openBookId = book.id
    dragDataUrl = ''
    if (book.coverDesign && typeof book.coverDesign === 'object') {
      state = { ...defaultState(), ...book.coverDesign }
    } else {
      state = defaultState()
    }
    lastSyncedBookTitle = book.title || ''
    lastSyncedBookAuthor = book.author || ''
    loadCoverImage(state.imagePath)
    syncControlsFromState()
    refreshGalleryStrip()
    scheduleRender()
  }

  function openStudio() {
    buildStudioUI()
    if (openBookId !== book.id) {
      hydrateForCurrentBook()
    } else {
      let changed = false
      if (book.title && book.title !== '未命名作品' && book.title !== lastSyncedBookTitle && state.title === lastSyncedBookTitle) {
        state.title = book.title
        state.sealText = (book.title.replace(/\s+/g, '') || '墨').slice(0, 1)
        changed = true
      }
      if (book.author !== lastSyncedBookAuthor && state.author === lastSyncedBookAuthor) {
        state.author = book.author || ''
        changed = true
      }
      lastSyncedBookTitle = book.title || ''
      lastSyncedBookAuthor = book.author || ''
      if (changed) syncControlsFromState()
      refreshGalleryStrip()
      scheduleRender()
    }
    workspace.hidden = true
    if ($('image-list')) $('image-list').hidden = true
    host.hidden = false
    if (toggleBtn) toggleBtn.setAttribute('aria-expanded', 'true')
    requestAnimationFrame(fitCanvasFrame)
    status('封面设计工作台 · 可自由定制纯文字或自定义图片封面')
  }

  function closeStudio() {
    if (host.hidden) return
    host.hidden = true
    workspace.hidden = false
    if (toggleBtn) toggleBtn.setAttribute('aria-expanded', 'false')
    document.dispatchEvent(new Event('editorresize'))
    status('已返回正文编辑')
  }

  actions.coverStudio = (forceOpen) => {
    if (forceOpen === true || host.hidden) openStudio()
    else closeStudio()
  }

  $('searchtoggle')?.addEventListener('click', () => {
    if (!host.hidden) closeStudio()
  })

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !host.hidden && !$('modal').open) {
      e.preventDefault()
      closeStudio()
    }
  })

  document.addEventListener('bookchange', () => {
    if (!host.hidden && openBookId !== book.id) hydrateForCurrentBook()
  })
})()
