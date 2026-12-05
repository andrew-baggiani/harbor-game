export type Source = { id: string; title: string; url: string; publisher: string };

/**
 * Every factual claim in the AI security guide, tool directory, assessment and runbook links to one of these.
 * Official vendor, regulator and standards pages first; press only where it reports an event or a third party's advice.
 * Checked December 2026 (see REVIEWED). When a vendor page moves, update the URL here and the stamp below.
 */
export const REVIEWED = "December 2026";
export const REVIEWED_ISO = "2026-12";

export const SOURCES: Source[] = [
  /* ---- OpenAI */
  { id: "oai-data-controls", title: "Data Controls FAQ", url: "https://help.openai.com/en/articles/7730893-data-controls-faq", publisher: "OpenAI Help Center" },
  { id: "oai-enterprise-privacy", title: "Enterprise privacy at OpenAI", url: "https://openai.com/enterprise-privacy/", publisher: "OpenAI" },
  { id: "oai-sso-business", title: "SSO for ChatGPT Business FAQ", url: "https://help.openai.com/en/articles/11489188-sso-for-chatgpt-business-faq", publisher: "OpenAI Help Center" },
  { id: "oai-hipaa", title: "HIPAA eligible products and functionality", url: "https://help.openai.com/en/articles/20001069-hipaa-eligible-products-and-functionality", publisher: "OpenAI Help Center" },
  { id: "oai-network", title: "Corporate network controls in ChatGPT Enterprise", url: "https://help.openai.com/en/articles/20001323-corporate-network-controls-in-chatgpt-enterprise", publisher: "OpenAI Help Center" },
  { id: "oai-atlas", title: "ChatGPT Atlas for Enterprise", url: "https://help.openai.com/en/articles/12603091-chatgpt-atlas-for-enterprise", publisher: "OpenAI Help Center" },
  { id: "oai-atlas-pi", title: "Hardening Atlas against prompt injection", url: "https://openai.com/index/hardening-atlas-against-prompt-injection", publisher: "OpenAI" },
  { id: "oai-identity", title: "Getting started with identity and provisioning in ChatGPT Enterprise", url: "https://help.openai.com/en/articles/9672121-getting-started-with-identity-and-provisioning-in-chatgpt-enterprise-edu-and-chatgpt-for-teachers", publisher: "OpenAI Help Center" },
  { id: "oai-onboard", title: "Onboarding employees with existing ChatGPT accounts", url: "https://help.openai.com/en/articles/10479654", publisher: "OpenAI Help Center" },
  { id: "oai-quickstart", title: "ChatGPT Enterprise admin quickstart", url: "https://help.openai.com/en/articles/20001264-chatgpt-enterprise-admin-quickstart", publisher: "OpenAI Help Center" },

  /* ---- Microsoft */
  { id: "ms-copilot-privacy", title: "Microsoft Copilot privacy controls", url: "https://support.microsoft.com/en-us/microsoft-copilot/microsoft-copilot-privacy-controls", publisher: "Microsoft Support" },
  { id: "ms-edp", title: "Enterprise data protection in Microsoft 365 Copilot and Copilot Chat", url: "https://learn.microsoft.com/en-us/copilot/microsoft-365/enterprise-data-protection", publisher: "Microsoft Learn" },
  { id: "ms-websearch", title: "Data, privacy, and security for web search in Microsoft Copilot and Copilot Chat", url: "https://learn.microsoft.com/en-us/copilot/microsoft-365/manage-public-web-access", publisher: "Microsoft Learn" },
  { id: "ms-security-copilot", title: "Configure data security for Microsoft 365 Copilot", url: "https://learn.microsoft.com/en-us/copilot/microsoft-365/configure-data-security-copilot", publisher: "Microsoft Learn" },
  { id: "ms-purview-ai", title: "Microsoft Purview protections for generative AI apps", url: "https://learn.microsoft.com/en-us/purview/ai-microsoft-purview", publisher: "Microsoft Learn" },
  { id: "ms-purview-other", title: "Purview capabilities supported for third-party AI sites", url: "https://learn.microsoft.com/en-us/purview/ai-other-apps", publisher: "Microsoft Learn" },
  { id: "ms-dlp-paste", title: "Restrict pasting sensitive content into browsers with endpoint DLP", url: "https://learn.microsoft.com/en-us/purview/endpoint-dlp-create-policy-restrict-paste-in-browsers", publisher: "Microsoft Learn" },
  { id: "ms-genai-apps", title: "Discover, monitor and block generative AI apps", url: "https://learn.microsoft.com/en-us/microsoft-365/copilot/manage-generative-ai-apps", publisher: "Microsoft Learn" },
  { id: "ms-consent", title: "Configure how users consent to applications", url: "https://learn.microsoft.com/en-us/entra/identity/enterprise-apps/configure-user-consent", publisher: "Microsoft Learn" },
  { id: "ms-trv2", title: "Set up tenant restrictions v2", url: "https://learn.microsoft.com/en-us/entra/external-id/tenant-restrictions-v2", publisher: "Microsoft Learn" },
  { id: "teams-bots", title: "Manage external bots and their access to meetings hosted in your organization", url: "https://learn.microsoft.com/en-us/microsoftteams/manage-external-bots", publisher: "Microsoft Learn" },
  { id: "edge-pagecontext", title: "EdgeEntraCopilotPageContext policy", url: "https://learn.microsoft.com/en-us/deployedge/microsoft-edge-browser-policies/edgeentracopilotpagecontext", publisher: "Microsoft Learn" },
  { id: "ms-gcch", title: "Microsoft 365 Copilot is now available in GCC High", url: "https://techcommunity.microsoft.com/blog/publicsectorblog/microsoft-365-copilot-is-now-available-in-gcc-high/4473310", publisher: "Microsoft Tech Community" },
  { id: "agent365-ga", title: "Microsoft Agent 365 now generally available", url: "https://www.microsoft.com/en-us/security/blog/2026/05/01/microsoft-agent-365-now-generally-available-expands-capabilities-and-integrations/", publisher: "Microsoft Security blog" },
  { id: "ms-ai-role", title: "Configure privileged roles to manage AI", url: "https://microsoft.github.io/zerotrustassessment/docs/workshop-guidance/AI/AI_149", publisher: "Microsoft Zero Trust Assessment" },
  { id: "ms-gdap-tasks", title: "GDAP role guidance: least-privileged roles by task", url: "https://learn.microsoft.com/en-us/partner-center/gdap-least-privileged-roles-by-task", publisher: "Microsoft Learn" },

  /* ---- Google */
  { id: "gem-consumer", title: "Gemini Apps Privacy Hub", url: "https://support.google.com/gemini/answer/13594961?hl=en", publisher: "Google Gemini Help" },
  { id: "gem-privacy-hub", title: "Generative AI in Google Workspace Privacy Hub", url: "https://knowledge.workspace.google.com/admin/generative-ai/generative-ai-in-google-workspace-privacy-hub?hl=en", publisher: "Google Workspace Admin Help" },
  { id: "gem-app", title: "Turn the Gemini app on or off", url: "https://knowledge.workspace.google.com/admin/generative-ai/gemini-app", publisher: "Google Workspace Admin Help" },
  { id: "gem-features", title: "Manage access to Gemini features in Workspace services", url: "https://knowledge.workspace.google.com/admin/gemini/manage-access-to-gemini-features-in-workspace-services", publisher: "Google Workspace Admin Help" },
  { id: "gem-wsi", title: "Control Workspace Intelligence for generative AI features", url: "https://knowledge.workspace.google.com/admin/generative-ai/workspace-intelligence/control-workspace-intelligence", publisher: "Google Workspace Admin Help" },
  { id: "g-api-controls", title: "Control which third-party & internal apps access Google Workspace data", url: "https://knowledge.workspace.google.com/admin/apps/control-which-third-party-and-internal-apps-access-google-workspace-data", publisher: "Google Workspace Admin Help" },
  { id: "meet-notes", title: "Let Google Meet AI take notes for my users", url: "https://knowledge.workspace.google.com/admin/meet/let-google-meet-ai-take-notes-for-my-users?hl=en", publisher: "Google Workspace Admin Help" },
  { id: "chrome-gemini", title: "Gemini in Chrome (admin settings)", url: "https://support.google.com/chrome/a/answer/16291696", publisher: "Chrome Enterprise Help" },
  { id: "chrome-ext", title: "Configure ExtensionSettings policy", url: "https://support.google.com/chrome/a/answer/9867568", publisher: "Chrome Enterprise Help" },

  /* ---- Anthropic */
  { id: "anthropic-consumer", title: "Updates to our consumer terms", url: "https://www.anthropic.com/news/updates-to-our-consumer-terms", publisher: "Anthropic" },
  { id: "claude-team", title: "What is the Team plan?", url: "https://support.claude.com/en/articles/9266767-what-is-the-team-plan", publisher: "Claude Help Center" },
  { id: "claude-ent-plan", title: "What is the Enterprise plan?", url: "https://support.claude.com/en/articles/9797531-what-is-the-enterprise-plan", publisher: "Claude Help Center" },
  { id: "claude-baa", title: "Business Associate Agreements (BAA) for commercial customers", url: "https://support.claude.com/en/articles/8114513", publisher: "Claude Help Center" },
  { id: "claude-tenant", title: "Enforce network-level access control with Tenant Restrictions", url: "https://support.claude.com/en/articles/13198485-enforce-network-level-access-control-with-tenant-restrictions", publisher: "Claude Help Center" },

  /* ---- Other assistants */
  { id: "xai-faq", title: "xAI Consumer FAQs", url: "https://x.ai/legal/faq", publisher: "xAI" },
  { id: "grok-business", title: "Grok Business", url: "https://grok.com/news/grok-business", publisher: "xAI" },
  { id: "meta-recs", title: "Improving your recommendations on our apps with AI at Meta", url: "https://about.fb.com/news/2025/10/improving-your-recommendations-apps-ai-meta/", publisher: "Meta Newsroom" },
  { id: "pplx-data", title: "Data collection at Perplexity", url: "https://www.perplexity.ai/help-center/en/articles/11564572-data-collection-at-perplexity", publisher: "Perplexity Help Center" },
  { id: "pplx-ent", title: "Data retention and privacy for Enterprise organizations and users", url: "https://www.perplexity.ai/help-center/en/articles/11187708-data-retention-and-privacy-for-enterprise-organizations-and-users", publisher: "Perplexity Help Center" },
  { id: "deepseek-pp", title: "DeepSeek Privacy Policy", url: "https://cdn.deepseek.com/policies/en-US/deepseek-privacy-policy.html", publisher: "DeepSeek" },

  /* ---- AI inside everyday tools */
  { id: "zoom-terms", title: "Zoom Terms of Service, section 10.2", url: "https://www.zoom.com/en/trust/terms/", publisher: "Zoom" },
  { id: "slack-ai", title: "Security for AI features in Slack", url: "https://slack.com/help/articles/28310650165907", publisher: "Slack Help Center" },
  { id: "notion-ai", title: "Notion AI security & privacy practices", url: "https://www.notion.com/help/notion-ai-security-practices", publisher: "Notion Help Center" },
  { id: "hubspot-ai", title: "Manage your AI settings", url: "https://knowledge.hubspot.com/account-management/manage-your-ai-settings", publisher: "HubSpot Knowledge Base" },
  { id: "sf-trust", title: "Trust Layer", url: "https://developer.salesforce.com/docs/ai/agentforce/guide/trust.html", publisher: "Salesforce Developers" },
  { id: "grammarly-genai", title: "Turn off generative AI for my team", url: "https://support.grammarly.com/hc/en-us/articles/18192682302605-Turn-off-generative-AI-for-my-team", publisher: "Grammarly Support" },
  { id: "adobe-firefly", title: "Firefly AI approach", url: "https://business.adobe.com/products/firefly-business/firefly-ai-approach", publisher: "Adobe" },
  { id: "otter-hipaa", title: "Otter.ai achieves HIPAA compliance", url: "https://otter.ai/blog/otter-ai-achieves-hipaa-compliance", publisher: "Otter.ai" },
  { id: "gh-training", title: "Updates to GitHub Copilot interaction data usage policy", url: "https://github.blog/news-insights/company-news/updates-to-github-copilot-interaction-data-usage-policy/", publisher: "GitHub blog" },
  { id: "apple-dep", title: "Device management restrictions for Apple devices", url: "https://support.apple.com/guide/deployment/dep739685973", publisher: "Apple Platform Deployment" },
  { id: "cf-categories", title: "Domain categories", url: "https://developers.cloudflare.com/cloudflare-one/traffic-policies/domain-categories/", publisher: "Cloudflare Docs" },

  /* ---- Shadow AI tooling named in the guide */
  { id: "dx-interview", title: "Interview with DefensX at ChannelCon 2026", url: "https://www.defensx.com/news/interview-with-defensx-at-channelcon-2026/", publisher: "DefensX" },
  { id: "ps-s1", title: "SentinelOne acquires Prompt Security", url: "https://www.sentinelone.com/blog/a-new-chapter-for-ai-and-cybersecurity-sentinelone-acquires-prompt-security/", publisher: "SentinelOne" },
  { id: "zen-saas", title: "Agentic SaaS security", url: "https://zenity.io/use-cases/agent-type/agentic-saas", publisher: "Zenity" },

  /* ---- Threats and standards */
  { id: "owasp-llm01", title: "LLM01:2025 Prompt Injection", url: "https://genai.owasp.org/llmrisk/llm01-prompt-injection/", publisher: "OWASP GenAI Security Project" },
  { id: "echoleak", title: "EchoLeak: the first real-world zero-click prompt injection exploit in a production LLM system", url: "https://arxiv.org/abs/2509.10540v1", publisher: "arXiv" },
  { id: "gartner-browsers", title: "Block all AI browsers for the foreseeable future: Gartner", url: "https://www.theregister.com/2025/12/08/gartner_recommends_ai_browser_ban/", publisher: "The Register (reporting a Gartner advisory)" },
  { id: "ic3-voice", title: "Senior US officials impersonated in malicious messaging campaign (I-051525-PSA)", url: "https://www.ic3.gov/PSA/2025/PSA250515", publisher: "FBI Internet Crime Complaint Center" },
  { id: "fincen-deepfake", title: "FinCEN issues alert on fraud schemes involving deepfake media (FIN-2024-Alert004)", url: "https://www.fincen.gov/news/news-releases/fincen-issues-alert-fraud-schemes-involving-deepfake-media-targeting-financial", publisher: "FinCEN" },
  { id: "arup", title: "Arup revealed as victim of a deepfake video-call scam", url: "https://fortune.com/europe/2024/05/17/arup-deepfake-fraud-scam-victim-hong-kong-25-million-cfo/", publisher: "Fortune" },
  { id: "fbi-deepfake-hire", title: "FBI: beware deepfakes in remote job interviews", url: "https://www.infosecurity-magazine.com/news/fbi-beware-deepfakes-remote-jobs", publisher: "Infosecurity Magazine" },

  /* ---- Regulated clients */
  { id: "hhs-cloud", title: "Guidance on HIPAA and cloud computing", url: "https://www.hhs.gov/hipaa/for-professionals/special-topics/cloud-computing", publisher: "U.S. HHS" },
  { id: "hhs-breach", title: "Breach Notification Rule", url: "https://www.hhs.gov/hipaa/for-professionals/breach-notification/index.html", publisher: "U.S. HHS" },
  { id: "aba-512", title: "ABA ethics opinion on generative AI offers useful framework (Formal Opinion 512)", url: "https://www.americanbar.org/groups/business_law/resources/business-law-today/2024-october/aba-ethics-opinion-generative-ai-offers-useful-framework/", publisher: "American Bar Association" },
  { id: "ftc-safeguards", title: "Standards for Safeguarding Customer Information (final rule, notification requirement)", url: "https://www.federalregister.gov/documents/2023/11/13/2023-24412/standards-for-safeguarding-customer-information", publisher: "Federal Register" },
  { id: "dfars-7012", title: "48 CFR 252.204-7012: Safeguarding covered defense information and cyber incident reporting", url: "https://www.law.cornell.edu/cfr/text/48/252.204-7012", publisher: "Cornell Law LII" },
];

export const sourceById = (id: string) => SOURCES.find((s) => s.id === id);
