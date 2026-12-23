import { Route, Routes } from "react-router";
import Layout from "./components/Layout";
import ComparisonPage from "./pages/ComparisonPage";
import HeadlinesPage from "./pages/HeadlinesPage";
import HowItWorksPage from "./pages/HowItWorksPage";
import NotFoundPage from "./pages/NotFoundPage";
import SavedPage from "./pages/SavedPage";
import TodayPage from "./pages/TodayPage";

export default function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<TodayPage />} />
        <Route path="c/:id" element={<ComparisonPage />} />
        <Route path="headlines" element={<HeadlinesPage />} />
        <Route path="saved" element={<SavedPage />} />
        <Route path="how-it-works" element={<HowItWorksPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
