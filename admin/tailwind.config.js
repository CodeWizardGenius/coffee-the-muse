/** @type {import('tailwindcss').Config} */
export default {
  darkMode: "class",
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: { espresso: "#1E1410", cream: "#F3EBDD", caramel: "#C08552" },
      // MuseEmoji yalnızca Windows 7'de yüklenir (src/lib/emoji.ts); sonda durur ki harf ve rakamlar hep asıl yazı tipinden gelsin
      fontFamily: { serif: ["Fraunces", "serif", "MuseEmoji"], sans: ["Inter", "system-ui", "sans-serif", "MuseEmoji"] }
    }
  },
  plugins: []
};
