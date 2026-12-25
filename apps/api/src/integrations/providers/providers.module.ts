import { Module } from "@nestjs/common";
import { MockOpenCageGeolocationProvider } from "./adapters/mock-opencage-geolocation.provider";
import { MockPvgisSolarProvider } from "./adapters/mock-pvgis-solar.provider";
import { CamsIrradianceService } from "./adapters/cams-irradiance.service";
import { OpenMeteoAirQualityProvider } from "./adapters/open-meteo-air-quality.provider";
import { OpenMeteoAirHistoryProvider } from "./adapters/open-meteo-air-history.provider";
import { OpenMeteoPeriodWeatherProvider } from "./adapters/open-meteo-period-weather.provider";
import { OpenMeteoWeatherProvider } from "./adapters/open-meteo-weather.provider";
import { OpenCageGeolocationProvider } from "./adapters/opencage-geolocation.provider";
import { OpenWeatherWeatherProvider } from "./adapters/openweather-weather.provider";
import { PvgisSolarProvider } from "./adapters/pvgis-solar.provider";
import {
  AIR_QUALITY_PROVIDER_TOKEN,
  PERIOD_WEATHER_PROVIDER_TOKEN,
  GEOLOCATION_PROVIDER_TOKEN,
  SOLAR_PROVIDER_TOKEN,
  WEATHER_PROVIDER_TOKEN
} from "./common/provider.tokens";
import { ProvidersController } from "./providers.controller";
import { PeriodWeatherOrchestratorService } from "./strategy/period-weather-orchestrator.service";
import { GeolocationProviderOrchestratorService } from "./strategy/geolocation-provider-orchestrator.service";
import { ProviderSelectionService } from "./strategy/provider-selection.service";
import { SolarProviderOrchestratorService } from "./strategy/solar-provider-orchestrator.service";
import { WeatherProviderOrchestratorService } from "./strategy/weather-provider-orchestrator.service";

@Module({
  controllers: [ProvidersController],
  providers: [
    MockPvgisSolarProvider,
    PvgisSolarProvider,
    OpenMeteoWeatherProvider,
    OpenMeteoPeriodWeatherProvider,
    OpenMeteoAirHistoryProvider,
    CamsIrradianceService,
    PeriodWeatherOrchestratorService,
    OpenMeteoAirQualityProvider,
    OpenWeatherWeatherProvider,
    MockOpenCageGeolocationProvider,
    OpenCageGeolocationProvider,
    ProviderSelectionService,
    SolarProviderOrchestratorService,
    WeatherProviderOrchestratorService,
    GeolocationProviderOrchestratorService,
    {
      provide: SOLAR_PROVIDER_TOKEN,
      useExisting: SolarProviderOrchestratorService
    },
    {
      provide: WEATHER_PROVIDER_TOKEN,
      useExisting: WeatherProviderOrchestratorService
    },
    {
      provide: GEOLOCATION_PROVIDER_TOKEN,
      useExisting: GeolocationProviderOrchestratorService
    },
    {
      // Open-Meteo hours with CAMS as second irradiance source (ADR-0011, ADR-0013).
      provide: PERIOD_WEATHER_PROVIDER_TOKEN,
      useExisting: PeriodWeatherOrchestratorService
    },
    {
      provide: AIR_QUALITY_PROVIDER_TOKEN,
      useExisting: OpenMeteoAirQualityProvider
    }
  ],
  exports: [
    SOLAR_PROVIDER_TOKEN,
    WEATHER_PROVIDER_TOKEN,
    GEOLOCATION_PROVIDER_TOKEN,
    AIR_QUALITY_PROVIDER_TOKEN,
    PERIOD_WEATHER_PROVIDER_TOKEN,
    ProviderSelectionService,
    CamsIrradianceService,
    OpenMeteoAirHistoryProvider,
    SolarProviderOrchestratorService,
    WeatherProviderOrchestratorService,
    GeolocationProviderOrchestratorService
  ]
})
export class ProvidersModule {}
