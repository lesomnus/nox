import { Navigate, Route, Routes } from "react-router-dom";
import { AssetPage } from "./pages/asset";
import { Assets } from "./pages/assets";
import { Shell } from "./shell";

export function App() {
  return (
    <Shell>
      <Routes>
        <Route path="/" element={<Navigate to="/assets" />} />
        <Route path="/assets" element={<Assets />} />
        <Route path="/assets/:id" element={<AssetPage />} />
      </Routes>
    </Shell>
  );
}
