// agent bridge 集群（自 lib/gateway.ts 整体移出，行为零变化）：
// 5 个脱敏清单 handler + handleSearchInstance/handleSearchSiteInstance/handleSearchAggregate——脱敏边界落为文件边界，本文件无任何 key 读取路径（R8：eligibility 的 rerank 维度经 aggregate.ts 的 isRerankConfiguredForEligibility 以布尔进入，eslint 红线封死 '@/lib/storage' 与 '../storage' 双形式的 key 面导入）。
import type { AggregateSearchReply, SearchReply } from '../messaging';
import type { AgentInstance, AgentListAggregatesReply, AgentListEnginesReply, AgentListProvidersReply, AgentListSitesReply, AgentSearchAggregateRequest, AgentSearchInstanceRequest, AgentSearchSiteRequest, AgentSiteSearchReply } from '../agent-bridge';
import { buildSiteInstanceUrl } from '../site-instances';
import { resolveAggregateEligibility, extractorCapableEngineIds } from '../aggregate/eligibility';
import { allProviders } from '../providers/registry';
import { allEngines, matchEngineByUrl } from '../engines/registry';
import { runEngineSearch } from '../engine-search';
import {
  getAggregateInstances,
  getConfiguredProviderIds,
  getEngineSearchEnabled,
  getProviderInstances,
  getSiteInstanceDefinitions,
} from '../storage';
import { t, MSG } from '../i18n';
import { errorMessage, getSchemaReady } from './shared';
import { resolveInstance, runProviderSearch, toSearchError } from './search-core';
import { handleAggregateSearch, isRerankConfiguredForEligibility } from './aggregate';

/** Agent bridge 的脱敏 provider 清单：只公开能力、是否已配置与是否有实例，绝不返回 key。 */
export async function handleListAgentProviders(): Promise<AgentListProvidersReply> {
  await getSchemaReady();
  const [instances, configured] = await Promise.all([getProviderInstances(), getConfiguredProviderIds()]);
  const providersWithInstances = new Set(instances.map((i) => i.baseProviderId));
  return {
    providers: allProviders().map((provider) => ({
      id: provider.id,
      supportsAnswer: provider.supportsAnswer,
      configured: configured.includes(provider.id),
      ...(providersWithInstances.has(provider.id) ? { hasInstances: true } : {}),
    })),
  };
}

/** Agent bridge 的 engine 清单（脱敏）：只公开 id，供 agent 在调用 engine-search 前发现可用 engine。 */
export async function handleListAgentEngines(): Promise<AgentListEnginesReply> {
  await getSchemaReady();
  return { engines: allEngines().map((engine) => ({ id: engine.id })) };
}

/** Agent bridge v2：实例清单（脱敏，绝不返回 key）。实例无描述字段，Phase 1 label = name、description = ''。 */
export async function handleListAgentInstances(): Promise<{ instances: AgentInstance[] }> {
  await getSchemaReady();
  const [instances, configured] = await Promise.all([getProviderInstances(), getConfiguredProviderIds()]);
  const configuredSet = new Set(configured);
  return {
    instances: instances.map((instance) => ({
      id: instance.id,
      providerId: instance.baseProviderId,
      label: instance.name,
      description: '',
      configured: configuredSet.has(instance.baseProviderId),
    })),
  };
}

/** Agent bridge v2：按实例 id 解析并搜索（注入该实例的 per-instance options）。 */
export async function handleSearchInstance(request: AgentSearchInstanceRequest, signal?: AbortSignal): Promise<SearchReply> {
  await getSchemaReady();
  try {
    const query = request.query.trim();
    const resolution = await resolveInstance(request.instanceId);
    if (!resolution) {
      return { ok: false, error: { kind: 'keyMissing', message: t(MSG.error_no_provider_key) } };
    }
    const reply = await runProviderSearch(query, resolution, request.forceRefresh, signal);
    return reply;
  } catch (e) {
    return toSearchError(e);
  }
}

// === Agent bridge v2：站点实例 / 聚合实例（additive，不动既有 6 action 契约）===

// i18n 占位键名（同上方聚合占位键先例；词条落 lib/i18n.ts + _locales/{zh_CN,en}/messages.json）。
const MSG_AGENT_SITE_INSTANCE_UNKNOWN = 'error_site_instance_unknown';
// export 供 background.ts 的 agentBridgeClaim search-site 包装复用同一 i18n 键。
export const MSG_AGENT_ENGINE_SEARCH_DISABLED = 'error_agent_engine_search_disabled';

/** Agent bridge 的站点实例清单（脱敏）：id/名称/backing engine/目标站，无任何密钥。 */
export async function handleListAgentSites(): Promise<AgentListSitesReply> {
  await getSchemaReady();
  const definitions = await getSiteInstanceDefinitions();
  return {
    sites: definitions.map((definition) => ({
      id: definition.id,
      label: definition.name,
      engineId: definition.engineId,
      target: definition.target,
      description: '',
    })),
  };
}

/** Agent bridge 的聚合实例清单：members/topN 为非敏感定义数据；eligible 与 handleAggregateSearch 同源判定
 *  （rerank 维度以脱敏布尔进入——isRerankConfiguredForEligibility，RerankConfig 对象不出聚合域，R8）。 */
export async function handleListAgentAggregates(): Promise<AgentListAggregatesReply> {
  await getSchemaReady();
  const [instances, configured, providerInstances, rerankConfigured] = await Promise.all([
    getAggregateInstances(),
    getConfiguredProviderIds(),
    getProviderInstances(),
    isRerankConfiguredForEligibility(),
  ]);
  const eligibilityContext = {
    configuredProviderIds: configured,
    providerInstances,
    // R8 脱敏：本文件只持有「rerank 已配置」布尔。resolveAggregateEligibility 对该维度只做
    // isRerankConfigured（endpoint 非空）判定，下面的合成最小形状仅为通过类型面，零数据含义
    // （绝不携带真实 endpoint/apiKey）。
    rerankConfig: rerankConfigured ? { endpoint: 'configured' } : null,
  };
  return {
    aggregates: instances.map((instance) => ({
      id: instance.id,
      label: instance.name,
      eligible: resolveAggregateEligibility(instance, eligibilityContext).eligible,
      topN: instance.topN,
      members: instance.members,
    })),
  };
}

/** Agent bridge v2：站点实例搜索（构造站内 SERP URL → 临时 tab → backing engine 抽取）。
 *  reply 为 SearchReply 式 envelope：未知/已删 id、URL 构造失败统一 ok:false（search-instance 先例）；
 *  子开关 off 的折入在 background.ts 包装层（engine-search 先例）。 */
export async function handleSearchSiteInstance(request: AgentSearchSiteRequest, signal?: AbortSignal, innerBudgetMs?: number): Promise<AgentSiteSearchReply> {
  await getSchemaReady();
  try {
    const query = request.query.trim();
    const definition = (await getSiteInstanceDefinitions()).find((candidate) => candidate.id === request.siteId);
    if (!definition) {
      return { ok: false, error: { kind: 'unknown', message: t(MSG_AGENT_SITE_INSTANCE_UNKNOWN) } };
    }
    const serpUrl = buildSiteInstanceUrl(definition, query);
    if (!serpUrl) {
      return { ok: false, error: { kind: 'unknown', message: t(MSG_AGENT_SITE_INSTANCE_UNKNOWN) } };
    }
    // URL↔请求匹配文本直接取自构造出的 URL 本身（matchEngineByUrl 覆盖 zhannei surface）：
    // 与内容脚本的识别单一来源，构造模式变化时无需双处维护。
    const matchQuery = matchEngineByUrl(serpUrl)?.extractQuery(serpUrl) ?? query;
    const result = await runEngineSearch(
      { query, engineId: definition.engineId, serpUrl, matchQuery, ...(request.maxResults === undefined ? {} : { maxResults: request.maxResults }) },
      signal,
      { tabs: browser.tabs, ...(innerBudgetMs === undefined ? {} : { completeTimeoutMs: innerBudgetMs }) },
    );
    if (!('results' in result)) {
      // 抽取错误分型原样透传为 message（challenge/timeout/…），kind 归 'providerError'（引擎页侧失败，非 id/配置问题）。
      return { ok: false, error: { kind: 'providerError', message: result.error } };
    }
    return { ok: true, response: { query, engine: definition.engineId, results: result.results }, cache: { hit: false } };
  } catch (e) {
    return { ok: false, error: { kind: 'unknown', message: errorMessage(e) } };
  }
}

/** Agent bridge v2：聚合搜索。门控（additive 决策，与 runEngineAggregateMember 的用户 UI 豁免互补）：
 *  聚合含 extractor-capable 引擎成员时代 agent 打开第三方页 → 需 engine-search 子开关；纯 provider/
 *  实例成员聚合不受该子开关约束。判定与决策记录：docs/solutions/architecture-patterns/
 *  agent-aggregate-engine-member-gating.md。 */
export async function handleSearchAggregate(request: AgentSearchAggregateRequest, signal?: AbortSignal): Promise<AggregateSearchReply> {
  await getSchemaReady();
  const instance = (await getAggregateInstances()).find((candidate) => candidate.id === request.aggregateId);
  if (instance && extractorCapableEngineIds().some((engineId) => instance.members.includes(engineId)) && !(await getEngineSearchEnabled())) {
    return { ok: false, error: { kind: 'unknown', message: t(MSG_AGENT_ENGINE_SEARCH_DISABLED) } };
  }
  return handleAggregateSearch(
    { instanceId: request.aggregateId, query: request.query, ...(request.forceRefresh === undefined ? {} : { forceRefresh: request.forceRefresh }) },
    signal,
  );
}
