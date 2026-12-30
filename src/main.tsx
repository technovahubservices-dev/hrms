import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import App from "./App";
import "./index.css";
import { DataProvider } from "./lib/store";
import { AuthProvider } from "./lib/auth";
import { ThemeProvider } from "./lib/theme";

// A previous root deployment registered a service worker for the whole domain.
// Remove that registration when this build is mounted under /hrnova/ so it
// cannot keep serving the old root-scoped shell or assets.
if (import.meta.env.BASE_URL !== "/" && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    void navigator.serviceWorker.getRegistrations().then((registrations) =>
      Promise.all(
        registrations
          .filter((registration) => new URL(registration.scope).pathname === "/")
          .map((registration) => registration.unregister()),
      ),
    );
  });
}

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <ThemeProvider>
      <DataProvider>
        <AuthProvider>
          <BrowserRouter
            basename={import.meta.env.BASE_URL === "/" ? undefined : import.meta.env.BASE_URL.replace(/\/$/, "")}
          >
            <App />
          </BrowserRouter>
        </AuthProvider>
      </DataProvider>
    </ThemeProvider>
  </React.StrictMode>
);
