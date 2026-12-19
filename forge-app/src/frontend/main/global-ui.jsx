// Entry for the global:ui page.
import React from "react";
import ForgeReconciler from "@forge/react";
import { Global, Sidebar, LinkMenuItem, Main } from "@forge/react/global";
import { IndexBody } from '../shared/IndexBody.jsx';

// global:ui page (direct URL). The same body is the Jira Apps-menu page, see index-page/.
const App = () => (
  <Global>
    <Sidebar><LinkMenuItem label="Index" href="home" /></Sidebar>
    <Main><IndexBody /></Main>
  </Global>
);

ForgeReconciler.render(<React.StrictMode><App /></React.StrictMode>);
