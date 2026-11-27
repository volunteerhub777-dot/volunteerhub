'use strict';

/** Reusable populate descriptors so every endpoint returns the same brief shapes. */
const ORG_BRIEF = 'name logoUrl verificationStatus location';
const CAT_BRIEF = 'name slug icon color';
const VOLUNTEER_BRIEF = 'fullName email phone skills bio location totalHours avatarUrl';

const oppPopulate = [
  { path: 'organization', select: ORG_BRIEF },
  { path: 'category', select: CAT_BRIEF },
];

const ORG_PUBLIC = 'name description mission logoUrl website contact location verificationStatus focusAreas createdAt';

module.exports = { ORG_BRIEF, CAT_BRIEF, VOLUNTEER_BRIEF, ORG_PUBLIC, oppPopulate };
