import webVitals from "eslint-config-next/core-web-vitals";
import typescript from "eslint-config-next/typescript";
const config = [...webVitals, ...typescript];
export default config;
