/** @file Documents the optional browser-local Google Sheets configuration shape. The curator's Data tools also reads this file. */

window.OSKARS_LOCAL_CONFIG = {
  googleClientId: "your-google-oauth-client-id.apps.googleusercontent.com",
  googleSheets: {
    spreadsheetId: "your-private-google-sheet-id",
    signInMode: "oneTap", // 'oneTap': silent token first, popup consent only if needed. also supports 'redirect'/'popup'.
    // For redirect mode, use an authorized URI on the OAuth client.
    // redirectUri: 'http://localhost:8000/data-tools/',
    // Owner catalog ingestion in the curator's Data tools. Connect personal archive Sheets on data.html.
    ranges: {
      franchises: "'Franchises'!A:ZZ",
      directors: "'Directors'!A:ZZ",
      // directorsAndFranchises: "'Directors and Franchises'!A:Z",
    },
  },
};
