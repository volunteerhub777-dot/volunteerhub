'use strict';

const ApiError = require('../utils/ApiError');
const { sameId } = require('../utils/helpers');

/** Admin may manage everything; an organization only its own opportunities/applications/hours. */
function canManageOrg(actor, organizationId) {
  if (!actor) return false;
  if (actor.role === 'admin') return true;
  return actor.role === 'organization' && !!actor.organization && sameId(actor.organization, organizationId);
}

function assertCanManageOrg(actor, organizationId) {
  if (!canManageOrg(actor, organizationId)) {
    throw ApiError.forbidden('You can only manage resources that belong to your organization.');
  }
}

module.exports = { canManageOrg, assertCanManageOrg };
