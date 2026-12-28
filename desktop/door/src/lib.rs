//! What the window sees as one web address: Strata's own files from this computer, and `/api` passed on to the server.
mod api;
mod site;
pub use api::Api;
pub use site::Site;
