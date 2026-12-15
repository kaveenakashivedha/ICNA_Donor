// Everything the portal runs on in Azure. Deploy into an empty resource group:
//   az deployment group create -g <group> -f infra/main.bicep -p infra/main.parameters.json -p <secrets>
// See infra/README.md for the first deployment and for what each value means.

targetScope = 'resourceGroup'

@description('Azure region. Canada Central keeps donor data in Canada.')
param location string = resourceGroup().location

@description('Short name used at the start of every resource name, for example drp-prod.')
@minLength(3)
@maxLength(12)
param name string = 'drp-prod'

@description('Image version to run, usually the git commit. Blank on the very first deployment, before any image exists.')
param imageTag string = ''

@description('Where alerts are emailed.')
param alertEmail string

@description('The portal\'s public address if ICNA gives it its own domain, such as https://give.icna.org. Blank: Azure\'s own address.')
param portalUrl string = ''

@description('The API\'s own domain, if it has one, such as api.give.icna.org. Blank: Azure\'s own address.')
param apiHost string = ''

@description('Database size. Burstable suits launch; move to GeneralPurpose if the database is often busy.')
param postgresSku object = {
  name: 'Standard_B2ms'
  tier: 'Burstable'
}

param postgresAdminLogin string = 'drpadmin'

@secure()
param postgresAdminPassword string

@secure()
@description('Long random string. Signs sign-in tokens, so changing it signs everyone out.')
param djangoSecretKey string

@description('Settings that are not secret, passed to the API, worker and scheduler as they are. See backend/.env.example.')
param appSettings object = {}

@secure()
@description('Secret settings, such as STRIPE_SECRET_KEY. Blank values are left out. See backend/.env.example.')
param appSecrets object = {}

var suffix = uniqueString(resourceGroup().id)
var tag = empty(imageTag) ? '' : imageTag
// Until the first real image is pushed, every app runs Microsoft's small sample image
var placeholderImage = 'mcr.microsoft.com/k8se/quickstart:latest'
var apiImage = empty(tag) ? placeholderImage : '${registry.properties.loginServer}/drp-api:${tag}'
var frontendImage = empty(tag) ? placeholderImage : '${registry.properties.loginServer}/drp-frontend:${tag}'

var apiAppName = '${name}-api'
var frontendAppName = '${name}-portal'
// Azure names container apps <app>.<environment domain>, so both addresses are known before the apps exist
var apiFqdn = '${apiAppName}.${environment.properties.defaultDomain}'
var frontendUrl = empty(portalUrl) ? 'https://${frontendAppName}.${environment.properties.defaultDomain}' : portalUrl
var allowedHosts = empty(apiHost) ? apiFqdn : '${apiFqdn},${apiHost}'

// ── Network: the database is reachable only from inside it ───────────────────

resource vnet 'Microsoft.Network/virtualNetworks@2024-01-01' = {
  name: '${name}-vnet'
  location: location
  properties: {
    addressSpace: { addressPrefixes: ['10.40.0.0/16'] }
    subnets: [
      {
        name: 'apps'
        properties: {
          addressPrefix: '10.40.0.0/23'
          delegations: [{ name: 'apps', properties: { serviceName: 'Microsoft.App/environments' } }]
        }
      }
      {
        name: 'database'
        properties: {
          addressPrefix: '10.40.2.0/27'
          delegations: [{ name: 'database', properties: { serviceName: 'Microsoft.DBforPostgreSQL/flexibleServers' } }]
        }
      }
    ]
  }
}

resource databaseDns 'Microsoft.Network/privateDnsZones@2020-06-01' = {
  name: '${name}.private.postgres.database.azure.com'
  location: 'global'
}

resource databaseDnsLink 'Microsoft.Network/privateDnsZones/virtualNetworkLinks@2020-06-01' = {
  parent: databaseDns
  name: 'vnet'
  location: 'global'
  properties: {
    registrationEnabled: false
    virtualNetwork: { id: vnet.id }
  }
}

// ── Monitoring ────────────────────────────────────────────────────────────────

resource logs 'Microsoft.OperationalInsights/workspaces@2023-09-01' = {
  name: '${name}-logs'
  location: location
  properties: {
    sku: { name: 'PerGB2018' }
    retentionInDays: 90
  }
}

resource insights 'Microsoft.Insights/components@2020-02-02' = {
  name: '${name}-insights'
  location: location
  kind: 'web'
  properties: {
    Application_Type: 'web'
    WorkspaceResourceId: logs.id
  }
}

// ── Databases: one PostgreSQL server holding the three service databases ─────

resource postgres 'Microsoft.DBforPostgreSQL/flexibleServers@2024-08-01' = {
  name: '${name}-db-${suffix}'
  location: location
  sku: postgresSku
  properties: {
    version: '16'
    administratorLogin: postgresAdminLogin
    administratorLoginPassword: postgresAdminPassword
    storage: {
      storageSizeGB: 64
      autoGrow: 'Enabled'
    }
    backup: {
      // The longest Azure allows, copied to the paired region in case Canada Central is lost
      backupRetentionDays: 35
      geoRedundantBackup: 'Enabled'
    }
    network: {
      delegatedSubnetResourceId: '${vnet.id}/subnets/database'
      privateDnsZoneArmResourceId: databaseDns.id
      publicNetworkAccess: 'Disabled'
    }
    highAvailability: { mode: 'Disabled' }
  }
  dependsOn: [databaseDnsLink]
}

resource databases 'Microsoft.DBforPostgreSQL/flexibleServers/databases@2024-08-01' = [
  for db in ['drp_core', 'drp_donation', 'drp_payment']: {
    parent: postgres
    name: db
    properties: { charset: 'UTF8', collation: 'en_US.utf8' }
  }
]

// ── Redis: carries tasks from the API to the worker, and shares request limits ─

resource redis 'Microsoft.Cache/redisEnterprise@2025-04-01' = {
  name: '${name}-redis-${suffix}'
  location: location
  sku: { name: 'Balanced_B0' }
  properties: { minimumTlsVersion: '1.2' }
}

resource redisDatabase 'Microsoft.Cache/redisEnterprise/databases@2025-04-01' = {
  parent: redis
  name: 'default'
  properties: {
    clientProtocol: 'Encrypted'
    port: 10000
    clusteringPolicy: 'EnterpriseCluster'
    evictionPolicy: 'NoEviction' // Tasks must never be dropped to make room
    accessKeysAuthentication: 'Enabled'
  }
}

// ── Private files (offline gift proofs, receipts) until SharePoint is connected ─

resource storage 'Microsoft.Storage/storageAccounts@2023-05-01' = {
  name: take('drpfiles${suffix}', 24)
  location: location
  sku: { name: 'Standard_ZRS' }
  kind: 'StorageV2'
  properties: {
    minimumTlsVersion: 'TLS1_2'
    allowBlobPublicAccess: false
    supportsHttpsTrafficOnly: true
  }
}

resource fileService 'Microsoft.Storage/storageAccounts/fileServices@2023-05-01' = {
  parent: storage
  name: 'default'
  properties: {
    // Deleted files can be recovered for two weeks
    shareDeleteRetentionPolicy: { enabled: true, days: 14 }
  }
}

resource share 'Microsoft.Storage/storageAccounts/fileServices/shares@2023-05-01' = {
  parent: fileService
  name: 'private-files'
  properties: { shareQuota: 100 }
}

// ── Images ────────────────────────────────────────────────────────────────────

resource registry 'Microsoft.ContainerRegistry/registries@2023-07-01' = {
  name: take('drpimages${suffix}', 50)
  location: location
  sku: { name: 'Basic' }
  properties: { adminUserEnabled: false }
}

resource appIdentity 'Microsoft.ManagedIdentity/userAssignedIdentities@2023-01-31' = {
  name: '${name}-apps'
  location: location
}

resource pullImages 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: registry
  name: guid(registry.id, appIdentity.id, 'AcrPull')
  properties: {
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', '7f951dda-4ed3-4680-a7ca-43fe172d538d')
    principalId: appIdentity.properties.principalId
    principalType: 'ServicePrincipal'
  }
}

// ── Container Apps ────────────────────────────────────────────────────────────

resource environment 'Microsoft.App/managedEnvironments@2024-03-01' = {
  name: '${name}-env'
  location: location
  properties: {
    vnetConfiguration: { infrastructureSubnetId: '${vnet.id}/subnets/apps' }
    workloadProfiles: [{ name: 'Consumption', workloadProfileType: 'Consumption' }]
    appLogsConfiguration: {
      destination: 'log-analytics'
      logAnalyticsConfiguration: {
        customerId: logs.properties.customerId
        sharedKey: logs.listKeys().primarySharedKey
      }
    }
  }
}

resource environmentFiles 'Microsoft.App/managedEnvironments/storages@2024-03-01' = {
  parent: environment
  name: 'private-files'
  properties: {
    azureFile: {
      accountName: storage.name
      accountKey: storage.listKeys().keys[0].value
      shareName: share.name
      accessMode: 'ReadWrite'
    }
  }
}

// Secret settings from appSecrets, without the blank ones. Secret names must be lowercase with dashes.
var extraSecrets = filter(items(appSecrets), s => !empty(s.value))
var redisUrl = 'rediss://:${redisDatabase.listKeys().primaryKey}@${redis.properties.hostName}:10000/0?ssl_cert_reqs=required'

var backendSecrets = concat(
  [
    { name: 'django-secret-key', value: djangoSecretKey }
    { name: 'db-password', value: postgresAdminPassword }
    { name: 'redis-url', value: redisUrl }
    { name: 'insights', value: insights.properties.ConnectionString }
  ],
  map(extraSecrets, s => { name: toLower(replace(s.key, '_', '-')), value: s.value })
)

var backendEnv = concat(
  [
    { name: 'DJANGO_SETTINGS_MODULE', value: 'drp.settings.production' }
    { name: 'DJANGO_SECRET_KEY', secretRef: 'django-secret-key' }
    { name: 'ALLOWED_HOSTS', value: allowedHosts }
    { name: 'FRONTEND_URL', value: frontendUrl }
    { name: 'CORS_ALLOWED_ORIGINS', value: frontendUrl }
    { name: 'REDIS_URL', secretRef: 'redis-url' }
    { name: 'APPLICATIONINSIGHTS_CONNECTION_STRING', secretRef: 'insights' }
    { name: 'PROOF_STORAGE_DIR', value: '/data/proofs' }
    { name: 'RECEIPT_STORAGE_DIR', value: '/data/receipts' }
    { name: 'CORE_DB_HOST', value: postgres.properties.fullyQualifiedDomainName }
    { name: 'CORE_DB_PORT', value: '5432' }
    { name: 'CORE_DB_USER', value: postgresAdminLogin }
    { name: 'CORE_DB_PASSWORD', secretRef: 'db-password' }
    { name: 'DONATION_DB_HOST', value: postgres.properties.fullyQualifiedDomainName }
    { name: 'DONATION_DB_PORT', value: '5432' }
    { name: 'DONATION_DB_USER', value: postgresAdminLogin }
    { name: 'DONATION_DB_PASSWORD', secretRef: 'db-password' }
    { name: 'PAYMENT_DB_HOST', value: postgres.properties.fullyQualifiedDomainName }
    { name: 'PAYMENT_DB_PORT', value: '5432' }
    { name: 'PAYMENT_DB_USER', value: postgresAdminLogin }
    { name: 'PAYMENT_DB_PASSWORD', secretRef: 'db-password' }
  ],
  map(items(appSettings), s => { name: s.key, value: string(s.value) }),
  map(extraSecrets, s => { name: s.key, secretRef: toLower(replace(s.key, '_', '-')) })
)

var registries = [{ server: registry.properties.loginServer, identity: appIdentity.id }]
var identity = {
  type: 'UserAssigned'
  userAssignedIdentities: { '${appIdentity.id}': {} }
}
var filesVolume = [{
  name: 'private-files'
  storageType: 'AzureFile'
  storageName: environmentFiles.name
  mountOptions: 'uid=10001,gid=10001,dir_mode=0700,file_mode=0600'
}]
var filesMount = [{ volumeName: 'private-files', mountPath: '/data' }]

resource api 'Microsoft.App/containerApps@2024-03-01' = {
  name: apiAppName
  location: location
  identity: identity
  properties: {
    environmentId: environment.id
    workloadProfileName: 'Consumption'
    configuration: {
      // Public only because Stripe and PayPal must reach the webhooks. The browser talks to the portal.
      ingress: {
        external: true
        targetPort: empty(tag) ? 80 : 8000
        transport: 'http'
        allowInsecure: false
      }
      registries: registries
      secrets: backendSecrets
    }
    template: {
      containers: [
        {
          name: 'api'
          image: apiImage
          env: backendEnv
          resources: { cpu: json('1.0'), memory: '2Gi' }
          volumeMounts: filesMount
          probes: empty(tag) ? [] : [
            {
              type: 'Liveness'
              tcpSocket: { port: 8000 }
              periodSeconds: 20
            }
            {
              // Ready only when all three databases answer
              type: 'Readiness'
              httpGet: {
                path: '/health'
                port: 8000
                httpHeaders: [{ name: 'Host', value: apiFqdn }]
              }
              periodSeconds: 15
              failureThreshold: 3
            }
          ]
        }
      ]
      volumes: filesVolume
      scale: { minReplicas: 1, maxReplicas: 3 }
    }
  }
  dependsOn: [pullImages, databases]
}

resource portal 'Microsoft.App/containerApps@2024-03-01' = {
  name: frontendAppName
  location: location
  identity: identity
  properties: {
    environmentId: environment.id
    workloadProfileName: 'Consumption'
    configuration: {
      ingress: {
        external: true
        targetPort: empty(tag) ? 80 : 3000
        transport: 'http'
        allowInsecure: false
      }
      registries: registries
    }
    template: {
      containers: [
        {
          name: 'portal'
          image: frontendImage
          env: [
            { name: 'DJANGO_API_URL', value: 'https://${apiFqdn}' }
            { name: 'FRONTEND_URL', value: frontendUrl }
          ]
          resources: { cpu: json('0.5'), memory: '1Gi' }
          probes: empty(tag) ? [] : [
            { type: 'Liveness', tcpSocket: { port: 3000 }, periodSeconds: 20 }
          ]
        }
      ]
      scale: { minReplicas: 1, maxReplicas: 3 }
    }
  }
  dependsOn: [pullImages]
}

resource worker 'Microsoft.App/containerApps@2024-03-01' = {
  name: '${name}-worker'
  location: location
  identity: identity
  properties: {
    environmentId: environment.id
    workloadProfileName: 'Consumption'
    configuration: {
      registries: registries
      secrets: backendSecrets
    }
    template: {
      containers: [
        {
          name: 'worker'
          image: apiImage
          command: empty(tag) ? [] : ['celery', '-A', 'drp', 'worker', '--loglevel=info', '--concurrency=2']
          env: backendEnv
          resources: { cpu: json('1.0'), memory: '2Gi' }
          volumeMounts: filesMount
        }
      ]
      volumes: filesVolume
      scale: { minReplicas: 1, maxReplicas: 1 }
    }
  }
  dependsOn: [pullImages, databases]
}

// Starts the scheduled jobs. There must only ever be one, or every job would run twice.
resource scheduler 'Microsoft.App/containerApps@2024-03-01' = {
  name: '${name}-scheduler'
  location: location
  identity: identity
  properties: {
    environmentId: environment.id
    workloadProfileName: 'Consumption'
    configuration: {
      registries: registries
      secrets: backendSecrets
    }
    template: {
      containers: [
        {
          name: 'scheduler'
          image: apiImage
          command: empty(tag) ? [] : [
            'celery', '-A', 'drp', 'beat', '--loglevel=info'
            '--scheduler', 'django_celery_beat.schedulers:DatabaseScheduler'
            '--pidfile=/tmp/celerybeat.pid'
          ]
          env: backendEnv
          resources: { cpu: json('0.25'), memory: '0.5Gi' }
        }
      ]
      scale: { minReplicas: 1, maxReplicas: 1 }
    }
  }
  dependsOn: [pullImages, databases]
}

// Brings the databases up to date. The deployment workflow starts it before switching to a new version.
resource migrate 'Microsoft.App/jobs@2024-03-01' = {
  name: '${name}-migrate'
  location: location
  identity: identity
  properties: {
    environmentId: environment.id
    workloadProfileName: 'Consumption'
    configuration: {
      triggerType: 'Manual'
      replicaTimeout: 1800
      replicaRetryLimit: 0
      manualTriggerConfig: { parallelism: 1, replicaCompletionCount: 1 }
      registries: registries
      secrets: backendSecrets
    }
    template: {
      containers: [
        {
          name: 'migrate'
          image: apiImage
          command: empty(tag) ? [] : ['sh', 'scripts/migrate.sh']
          env: backendEnv
          resources: { cpu: json('0.5'), memory: '1Gi' }
        }
      ]
    }
  }
  dependsOn: [pullImages, databases]
}

// ── Alerts ────────────────────────────────────────────────────────────────────

resource alertGroup 'Microsoft.Insights/actionGroups@2023-01-01' = {
  name: '${name}-alerts'
  location: 'global'
  properties: {
    groupShortName: 'drpalerts'
    enabled: true
    emailReceivers: [{ name: 'team', emailAddress: alertEmail, useCommonAlertSchema: true }]
  }
}

// Checks from three places every five minutes that the portal and the API answer
var availabilityChecks = ['portal', 'api']
var checkUrls = {
  portal: frontendUrl
  api: 'https://${apiFqdn}/health'
}

resource webTests 'Microsoft.Insights/webtests@2022-06-15' = [
  for check in availabilityChecks: {
    name: '${name}-${check}-up'
    location: location
    tags: { 'hidden-link:${insights.id}': 'Resource' }
    kind: 'standard'
    properties: {
      SyntheticMonitorId: '${name}-${check}-up'
      Name: '${check} is up'
      Kind: 'standard'
      Enabled: true
      Frequency: 300
      Timeout: 30
      RetryEnabled: true
      Locations: [
        { Id: 'us-va-ash-azr' }
        { Id: 'us-il-ch1-azr' }
        { Id: 'us-ca-sjc-azr' }
      ]
      Request: { RequestUrl: checkUrls[check], HttpVerb: 'GET' }
      ValidationRules: { ExpectedHttpStatusCode: 200, SSLCheck: true, SSLCertRemainingLifetimeCheck: 14 }
    }
  }
]

resource downAlerts 'Microsoft.Insights/metricAlerts@2018-03-01' = [
  for (check, i) in availabilityChecks: {
    name: '${name}-${check}-down'
    location: 'global'
    properties: {
      description: 'The ${check} stopped answering from two or more places.'
      severity: 1
      enabled: !empty(tag) // The sample image that runs before the first release has no health check
      scopes: [webTests[i].id, insights.id]
      evaluationFrequency: 'PT1M'
      windowSize: 'PT5M'
      criteria: {
        'odata.type': 'Microsoft.Azure.Monitor.WebtestLocationAvailabilityCriteria'
        webTestId: webTests[i].id
        componentId: insights.id
        failedLocationCount: 2
      }
      actions: [{ actionGroupId: alertGroup.id }]
    }
  }
]

resource serverErrors 'Microsoft.Insights/metricAlerts@2018-03-01' = {
  name: '${name}-server-errors'
  location: 'global'
  properties: {
    description: 'The API failed more than 10 requests in 15 minutes.'
    severity: 2
    enabled: true
    scopes: [insights.id]
    evaluationFrequency: 'PT5M'
    windowSize: 'PT15M'
    criteria: {
      'odata.type': 'Microsoft.Azure.Monitor.SingleResourceMultipleMetricCriteria'
      allOf: [
        {
          criterionType: 'StaticThresholdCriterion'
          name: 'failed'
          metricName: 'requests/failed'
          metricNamespace: 'microsoft.insights/components'
          operator: 'GreaterThan'
          threshold: 10
          timeAggregation: 'Count'
        }
      ]
    }
    actions: [{ actionGroupId: alertGroup.id }]
  }
}

resource errorLogs 'Microsoft.Insights/scheduledQueryRules@2023-12-01' = {
  name: '${name}-error-logs'
  location: location
  properties: {
    description: 'More than 20 errors were logged in 15 minutes, for example failed payment events, emails or receipts.'
    severity: 2
    enabled: true
    scopes: [insights.id]
    evaluationFrequency: 'PT15M'
    windowSize: 'PT15M'
    criteria: {
      allOf: [
        {
          query: 'traces | where severityLevel >= 3'
          timeAggregation: 'Count'
          operator: 'GreaterThan'
          threshold: 20
          failingPeriods: { numberOfEvaluationPeriods: 1, minFailingPeriodsToAlert: 1 }
        }
      ]
    }
    actions: { actionGroups: [alertGroup.id] }
  }
}

var appsToWatch = [
  { key: 'api', id: api.id }
  { key: 'portal', id: portal.id }
  { key: 'worker', id: worker.id }
  { key: 'scheduler', id: scheduler.id }
]

resource restarts 'Microsoft.Insights/metricAlerts@2018-03-01' = [
  for app in appsToWatch: {
    name: '${name}-${app.key}-restarts'
    location: 'global'
    properties: {
      description: 'The ${app.key} restarted more than 3 times in 15 minutes.'
      severity: 2
      enabled: true
      scopes: [app.id]
      evaluationFrequency: 'PT5M'
      windowSize: 'PT15M'
      criteria: {
        'odata.type': 'Microsoft.Azure.Monitor.SingleResourceMultipleMetricCriteria'
        allOf: [
          {
            criterionType: 'StaticThresholdCriterion'
            name: 'restarts'
            metricName: 'RestartCount'
            metricNamespace: 'microsoft.app/containerapps'
            operator: 'GreaterThan'
            threshold: 3
            timeAggregation: 'Total'
          }
        ]
      }
      actions: [{ actionGroupId: alertGroup.id }]
    }
  }
]

var databaseLimits = {
  cpu_percent: 85
  storage_percent: 80
  memory_percent: 90
}

resource databaseAlerts 'Microsoft.Insights/metricAlerts@2018-03-01' = [
  for limit in items(databaseLimits): {
    name: '${name}-db-${replace(limit.key, '_', '-')}'
    location: 'global'
    properties: {
      description: 'Database ${replace(limit.key, '_', ' ')} stayed above ${limit.value}.'
      severity: 2
      enabled: true
      scopes: [postgres.id]
      evaluationFrequency: 'PT5M'
      windowSize: 'PT30M'
      criteria: {
        'odata.type': 'Microsoft.Azure.Monitor.SingleResourceMultipleMetricCriteria'
        allOf: [
          {
            criterionType: 'StaticThresholdCriterion'
            name: limit.key
            metricName: limit.key
            metricNamespace: 'Microsoft.DBforPostgreSQL/flexibleServers'
            operator: 'GreaterThan'
            threshold: limit.value
            timeAggregation: 'Average'
          }
        ]
      }
      actions: [{ actionGroupId: alertGroup.id }]
    }
  }
]

// ── Outputs the deployment workflow needs ────────────────────────────────────

output registryServer string = registry.properties.loginServer
output registryName string = registry.name
output apiApp string = api.name
output portalApp string = portal.name
output workerApp string = worker.name
output schedulerApp string = scheduler.name
output migrateJob string = migrate.name
output apiUrl string = 'https://${apiFqdn}'
output portalUrl string = frontendUrl
output stripeWebhookUrl string = 'https://${apiFqdn}/api/v1/payments/webhook/'
output paypalWebhookUrl string = 'https://${apiFqdn}/api/v1/payments/webhook/paypal/'
