import Resolver from '@forge/resolver';
import { MATCHER_VERSION } from '../../../src/matcher/index.js';

const resolver = new Resolver();

resolver.define('getText', () => `Decision Guard matcher ${MATCHER_VERSION}`);

export const handler = resolver.getDefinitions();
