// Entry for the Apps-menu index page (jira:globalPage).
import React from 'react';
import ForgeReconciler from '@forge/react';
import { IndexBody } from '../shared/IndexBody.jsx';

// jira:globalPage: appears under Apps in Jira's top navigation.
ForgeReconciler.render(<React.StrictMode><IndexBody /></React.StrictMode>);
