import type { Config } from "tailwindcss"
import tailwindcssAnimate from "tailwindcss-animate"
import tailwindcssTypography from "@tailwindcss/typography"
import tailwindcssForms from "@tailwindcss/forms"

const config: Config = {
  darkMode: ["class"],
  content: [
    './pages/**/*.{ts,tsx}',
    './components/**/*.{ts,tsx}',
    './app/**/*.{ts,tsx}',
    './src/**/*.{ts,tsx}',
  ],
  theme: {
    container: {
      center: true,
      padding: "1.5rem",
      screens: {
        "2xl": "1400px",
      },
    },
    extend: {
      colors: {
        border: "hsl(var(--border))",
        input: "hsl(var(--input))",
        ring: "hsl(var(--ring))",
        background: "hsl(var(--background))",
        foreground: "hsl(var(--foreground))",

        /* =========================================================
           MyVow brand palette
           plum   #660033  — primary, headers, deep surfaces
           rose   #E673AC  — accent, highlights, CTAs on dark
           leaf   #469110  — action / success / growth
           forest #00520A  — deep green, stability, footers
           ========================================================= */
        plum: {
          50: '#fdf2f8',
          100: '#fbe3ef',
          200: '#f6c2dc',
          300: '#ee94c2',
          400: '#e05f9f',
          500: '#c33c7d',
          600: '#a02664',
          700: '#801a4f',
          800: '#660033', // brand
          900: '#4d0026',
          950: '#33001a',
          DEFAULT: '#660033',
        },
        rose: {
          50: '#fdf3f8',
          100: '#fce7f1',
          200: '#f9cee2',
          300: '#f2a8ca',
          400: '#e673ac', // brand
          500: '#dc4f92',
          600: '#c53175',
          700: '#a4235d',
          800: '#88204e',
          900: '#722045',
          950: '#450b25',
          DEFAULT: '#e673ac',
        },
        leaf: {
          50: '#f4fce9',
          100: '#e6f8cf',
          200: '#cdf1a4',
          300: '#ade56e',
          400: '#8ed444',
          500: '#6fb926',
          600: '#469110', // brand
          700: '#3a7212',
          800: '#315a14',
          900: '#2b4d16',
          950: '#132a06',
          DEFAULT: '#469110',
        },
        forest: {
          50: '#f0fdf2',
          100: '#dcfce2',
          200: '#bbf7c7',
          300: '#86efa0',
          400: '#4ade71',
          500: '#22c44f',
          600: '#16a03c',
          700: '#157e33',
          800: '#00520a', // brand
          900: '#064420',
          950: '#032611',
          DEFAULT: '#00520a',
        },

        /* Semantic MyVow tokens (alpha-capable, driven by CSS vars in
           globals.css). Used across the app as bg-mv-plum, text-mv-ink/70, … */
        mv: {
          plum: "hsl(var(--mv-plum) / <alpha-value>)",
          'plum-soft': "hsl(var(--mv-plum-soft) / <alpha-value>)",
          rose: "hsl(var(--mv-rose) / <alpha-value>)",
          'rose-soft': "hsl(var(--mv-rose-soft) / <alpha-value>)",
          mist: "hsl(var(--mv-mist) / <alpha-value>)",
          'mist-soft': "hsl(var(--mv-mist-soft) / <alpha-value>)",
          blush: "hsl(var(--mv-blush) / <alpha-value>)",
          leaf: "hsl(var(--mv-leaf) / <alpha-value>)",
          forest: "hsl(var(--mv-forest) / <alpha-value>)",
          ink: "hsl(var(--mv-ink) / <alpha-value>)",
        },

        primary: {
          DEFAULT: "hsl(var(--primary))",
          foreground: "hsl(var(--primary-foreground))",
        },
        secondary: {
          DEFAULT: "hsl(var(--secondary))",
          foreground: "hsl(var(--secondary-foreground))",
        },
        accent: {
          DEFAULT: "hsl(var(--accent))",
          foreground: "hsl(var(--accent-foreground))",
        },
        muted: {
          DEFAULT: "hsl(var(--muted))",
          foreground: "hsl(var(--muted-foreground))",
        },
        destructive: {
          DEFAULT: "hsl(var(--destructive))",
          foreground: "hsl(var(--destructive-foreground))",
        },
        card: {
          DEFAULT: "hsl(var(--card))",
          foreground: "hsl(var(--card-foreground))",
        },
        popover: {
          DEFAULT: "hsl(var(--popover))",
          foreground: "hsl(var(--popover-foreground))",
        },
      },
      borderRadius: {
        lg: "var(--radius)",
        md: "calc(var(--radius) - 2px)",
        sm: "calc(var(--radius) - 4px)",
      },
      fontFamily: {
        sans: ["var(--font-inter)"],
        serif: ["var(--font-playfair)"],
      },
      keyframes: {
        "fade-in-up": {
          "0%": { opacity: "0", transform: "translateY(20px)" },
          "100%": { opacity: "1", transform: "translateY(0)" },
        },
        "pulse-soft": {
          "0%, 100%": { opacity: "1" },
          "50%": { opacity: "0.8" },
        },
      },
      animation: {
        "fade-in-up": "fade-in-up 0.5s ease-out",
        "pulse-soft": "pulse-soft 2s cubic-bezier(0.4, 0, 0.6, 1) infinite",
      },
    },
  },
  plugins: [
    tailwindcssAnimate,
    tailwindcssTypography,
    tailwindcssForms,
  ],
}
export default config
