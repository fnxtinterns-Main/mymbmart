'use client';

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';

interface VisionThemeContextValue {
  isDark: boolean;
  toggleTheme: () => void;
}

const VisionThemeContext = createContext<VisionThemeContextValue>({
  isDark: false,
  toggleTheme: () => {},
});

export function useVisionTheme() {
  return useContext(VisionThemeContext);
}

export function VisionThemeProvider({ children }: { children: React.ReactNode }) {
  const [isDark, setIsDark] = useState(false);

  useEffect(() => {
    localStorage.removeItem('mbm_vision_theme');
    const saved = localStorage.getItem('mbm_theme_v2');
    const dark = saved === 'dark';
    setIsDark(dark);
    document.documentElement.classList.toggle('dark', dark);
  }, []);

  const toggleTheme = useCallback(() => {
    setIsDark((prev) => {
      const next = !prev;
      document.documentElement.classList.toggle('dark', next);
      localStorage.setItem('mbm_theme_v2', next ? 'dark' : 'light');
      return next;
    });
  }, []);

  return (
    <VisionThemeContext.Provider value={{ isDark, toggleTheme }}>
      <div
        className={`min-h-screen transition-colors duration-300 ${
          isDark ? 'bg-mesh-dark text-slate-100' : 'bg-white text-slate-900'
        }`}
      >
        {children}
      </div>
    </VisionThemeContext.Provider>
  );
}
