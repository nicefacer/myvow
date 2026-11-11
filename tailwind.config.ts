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
           MyVow brand palette — mixed, not used at full strength.

           Source colours: plum #660033, rose #E673AC,
                           leaf #469110, forest #00520A

           The app is for women in the hardest season of their marriage,
           so the palette leads with warmth: blush and mist carry the
           large surfaces, rose carries the warmth and the calls to
           action, a dusty aubergine (plum warmed toward rose) carries
           depth and text, and the greens appear only for growth and
           success. Pure brand hexes live on `plum.brand`, `rose.400`,
           `leaf.700` and `forest.800` for the logo and brand moments.
           ========================================================= */
        /* Plum, warmed toward rose. #660033 at full strength is very loud
           over a large field, so the working ramp is a dusty aubergine.
           The pure brand hex is kept as `plum.brand` for the logo. */
        plum: {
          50: '#fdf5f9',
          100: '#f9e9f1',
          200: '#f1d0e0',
          300: '#e3acc4',
          400: '#cf85a4',
          500: '#b76487',
          600: '#9b4d6d',
          700: '#7c4064',
          800: '#5f2b45',
          900: '#4a2338',
          950: '#2e1522',
          brand: '#660033',
          DEFAULT: '#5f2b45',
        },
        /* Rose is the warmth the app leads with. Brand hex sits at 400. */
        rose: {
          50: '#fef5f9',
          100: '#fdeaf3',
          200: '#fad3e6',
          300: '#f3b0ce',
          400: '#e673ac', // brand
          500: '#d95c98',
          600: '#c04680',
          700: '#a13a69',
          800: '#853256',
          900: '#6f2c49',
          950: '#431228',
          DEFAULT: '#e673ac',
        },
        /* Greens are used sparingly — growth, success, confirmation. Muted
           so they never compete with the rose. */
        leaf: {
          50: '#f4faed',
          100: '#e7f3d8',
          200: '#cfe6b4',
          300: '#aed287',
          400: '#8bb95e',
          500: '#6da041',
          600: '#548a2a',
          700: '#469110', // brand
          800: '#3a6b1f',
          900: '#32591e',
          950: '#18300b',
          DEFAULT: '#548a2a',
        },
        forest: {
          50: '#f1f8f3',
          100: '#dcefe1',
          200: '#bbdcc5',
          300: '#8fc2a0',
          400: '#61a277',
          500: '#428457',
          600: '#316943',
          700: '#295537',
          800: '#00520a', // brand
          900: '#20422c',
          950: '#0f2417',
          DEFAULT: '#295537',
        },

        /* Semantic MyVow tokens (alpha-capable, driven by CSS vars in
           globals.css). Used across the app as bg-mv-plum, text-mv-ink/70, … */
        mv: {
          plum: "hsl(var(--mv-plum) / <alpha-value>)",
          'plum-soft': "hsl(var(--mv-plum-soft) / <alpha-value>)",
          mauve: "hsl(var(--mv-mauve) / <alpha-value>)",
          rose: "hsl(var(--mv-rose) / <alpha-value>)",
          // Text on light surfaces. --mv-rose is for fills and text on dark.
          'rose-ink': "hsl(var(--mv-rose-ink) / <alpha-value>)",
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
