import React from "react";
import ReactDOM from "react-dom/client";
import { HashRouter } from "react-router-dom";
import "./index.css";
import "./lib/emoji";
import { App } from "./App";
import { AuthProvider } from "./lib/auth";
import { watchPhoneUpdates } from "./lib/phone";

watchPhoneUpdates();

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <HashRouter><AuthProvider><App /></AuthProvider></HashRouter>
  </React.StrictMode>
);
