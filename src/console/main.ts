// Entry for /console/ (console/index.html). Everything this page loads must live under a deny-listed path (review F-01).
import "../ui/tokens.css";
import "./console.css";
import { startConsole } from "./app.ts";

void startConsole();
