// Only discard keys assigned by common share or ad platforms. Other query
// parameters may identify the actual page (for example a blog's post ID).
export const pageTrackingKey=key=>/^(?:utm_[a-z\d_]+|fbclid|gclid|igshid|mc_cid|mc_eid)$/i.test(key);
