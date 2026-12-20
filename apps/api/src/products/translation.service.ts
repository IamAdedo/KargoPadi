import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

@Injectable()
export class TranslationService {
  private readonly apiKey: string | undefined;

  constructor(config: ConfigService) {
    this.apiKey = config.get<string>('TRANSLATION_API_KEY') || undefined;
  }

  /**
   * Translate a Chinese title/attribute into English.
   * Falls back to the original text when no provider key is configured.
   */
  async translateToEnglish(text: string): Promise<string> {
    if (!this.apiKey) return text;
    // TODO: integrate DeepL / Google Translate once a provider key is available.
    return text;
  }
}
