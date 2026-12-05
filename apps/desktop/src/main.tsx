import React from "react";
import ReactDOM from "react-dom/client";
import "./styles/wt-wiki/tokens.css";
import "./styles/wt-wiki/fonts.css";
import "./styles/wt-wiki/components/navtabs.css";
import "./styles/wt-wiki/components/filters.css";
import "./styles/wt-wiki/components/unit-list.css";
import "./styles/wt-wiki/components/tree.css";
import "./index.css";
import App from "./App";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
