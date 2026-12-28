(() => {
  try {
    const root = document.documentElement;
    const appearanceRaw = localStorage.getItem('harnesys.appearance');
    let theme = null;
    let scale = null;
    let accent = null;
    let background = null;
    if (appearanceRaw) {
      const appearance = JSON.parse(appearanceRaw);
      theme = appearance?.theme;
      scale = appearance?.scale;
      accent = appearance?.accent;
      background = appearance?.background;
    }
    if (
      background === 'dots' ||
      background === 'void' ||
      background === 'grid' ||
      background === 'lattice' ||
      background === 'traces' ||
      background === 'bus' ||
      background === 'pads' ||
      background === 'die' ||
      background === 'horizon' ||
      background === 'gradient'
    ) {
      root.dataset.background = background;
    }
    if (theme !== 'light' && theme !== 'dark' && theme !== 'system') {
      theme = localStorage.getItem('theme');
    }
    const resolved =
      theme === 'light' || theme === 'dark'
        ? theme
        : window.matchMedia('(prefers-color-scheme: dark)').matches
          ? 'dark'
          : 'light';
    root.classList.remove('light', 'dark');
    root.classList.add(resolved);
    const themeColor = document.querySelector('meta[name="theme-color"]');
    if (themeColor) {
      themeColor.setAttribute('content', resolved === 'dark' ? '#0f1114' : '#f4f5f6');
    }
    if (scale !== 'small' && scale !== 'middle' && scale !== 'large' && scale !== 'extra') {
      scale = localStorage.getItem('ui-scale');
    }
    if (scale === 'small' || scale === 'middle' || scale === 'large' || scale === 'extra') {
      root.dataset.scale = scale;
    }
    if (
      accent !== 'red' &&
      accent !== 'orange' &&
      accent !== 'yellow' &&
      accent !== 'green' &&
      accent !== 'iris' &&
      accent !== 'indigo' &&
      accent !== 'violet'
    ) {
      accent = localStorage.getItem('ui-accent');
    }
    if (
      accent === 'red' ||
      accent === 'orange' ||
      accent === 'yellow' ||
      accent === 'green' ||
      accent === 'iris' ||
      accent === 'indigo' ||
      accent === 'violet'
    ) {
      root.dataset.accent = accent;
    }
    const chatPrefs = localStorage.getItem('studio-chat-preferences');
    if (chatPrefs) {
      const chatFont = JSON.parse(chatPrefs).state.chatFontSize;
      if (
        chatFont === 'small' ||
        chatFont === 'medium' ||
        chatFont === 'large' ||
        chatFont === 'xl'
      ) {
        root.dataset.chatFont = chatFont;
      }
    }
  } catch {
    // Ignore storage or JSON errors before app hydration.
  }
})();
