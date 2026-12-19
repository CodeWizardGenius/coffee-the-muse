/** @type {import('tailwindcss').Config} */
export default {
  darkMode: "class",
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: { espresso: "#1E1410", cream: "#F3EBDD", caramel: "#C08552" },
      fontFamily: { serif: ["Fraunces", "serif"], sans: ["Inter", "system-ui", "sans-serif"] }
    }
  },
  plugins: []
};
