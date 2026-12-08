import { Telegraf } from 'telegraf';
import type { BotConfig } from '../types/index.js';
import { createLogger, type BotLogger } from '../utils/logger.js';

export type SignalCallback = (rawMessage: string, sourceChannel: string) => Promise<void>;

/**
 * Listens to configured Telegram signal channels via Telegraf v4 and delivers owner messages.
 */
export class TelegramListener {
  private readonly bot: Telegraf;
  private readonly logger: BotLogger;
  private signalHandler: SignalCallback | null = null;

  constructor(private readonly config: BotConfig) {
    this.bot = new Telegraf(config.telegram.botToken);
    this.logger = createLogger(config.mode);

    const handleIncoming = async (text: string, channelRef: string) => {
      if (!this.signalHandler) return;
      const allowed = this.config.telegram.signalChannels;
      if (
        allowed.length > 0 &&
        !allowed.some((ch) => ch.toLowerCase() === channelRef.toLowerCase())
      ) {
        return;
      }
      await this.signalHandler(text, channelRef);
    };

    this.bot.on('channel_post', async (ctx) => {
      const post = ctx.channelPost;
      if ('text' in post && post.text) {
        const ref = post.chat.username ? `@${post.chat.username}` : String(post.chat.id);
        await handleIncoming(post.text, ref);
      }
    });

    this.bot.on('text', async (ctx) => {
      const ref =
        'username' in ctx.chat && ctx.chat.username
          ? `@${ctx.chat.username}`
          : String(ctx.chat.id);
      await handleIncoming(ctx.message.text, ref);
    });
  }

  /**
   * Registers a callback invoked for every matching Telegram signal.
   */
  onSignal(cb: SignalCallback): void {
    this.signalHandler = cb;
  }

  /**
   * Sends a MarkdownV2 message to a Telegram chat.
   */
  async sendMessage(chatId: string, msg: string): Promise<void> {
    await this.bot.telegram.sendMessage(chatId, msg, { parse_mode: 'MarkdownV2' });
  }

  /**
   * Starts long polling for Telegram updates.
   */
  async start(): Promise<void> {
    await this.bot.launch();
    this.logger.info('TELEGRAM', 'Listener started');
  }

  /**
   * Stops the Telegraf bot gracefully.
   */
  stop(reason = 'SIGTERM'): void {
    this.bot.stop(reason);
    this.logger.info('TELEGRAM', `Listener stopped (${reason})`);
  }
}
