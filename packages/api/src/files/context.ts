import path from 'path';
import fs from 'fs/promises';
import { logger } from '@librechat/data-schemas';
import { FileSources, mergeFileConfig } from 'librechat-data-provider';
import type { IMongoFile } from '@librechat/data-schemas';
import type { ServerRequest } from '~/types';
import { processTextWithTokenLimit } from '~/utils/text';

/**
 * Extracts text context from attachments and returns formatted text.
 * This handles text that was already extracted from files (OCR, transcriptions, document text, etc.)
 * @param params - The parameters object
 * @param params.attachments - Array of file attachments
 * @param params.req - Express request object for config access
 * @param params.tokenCountFn - Function to count tokens in text
 * @returns The formatted file context text, or undefined if no text found
 */
export async function extractFileContext({
  attachments,
  req,
  tokenCountFn,
}: {
  attachments: IMongoFile[];
  req?: ServerRequest;
  tokenCountFn: (text: string) => number;
}): Promise<string | undefined> {
  console.log('📄📄📄 [extractFileContext] FUNCTION ENTRY - NEW VERSION 2024');
  console.log('📄 [extractFileContext] Called with:', {
    attachmentsCount: attachments?.length || 0,
    attachmentDetails: attachments?.map((f) => ({
      filename: f.filename,
      type: f.type,
      source: f.source,
      hasText: !!f.text,
      hasFilepath: !!f.filepath,
    })) || [],
  });
  
  if (!attachments || attachments.length === 0) {
    console.log('📄 [extractFileContext] No attachments, returning undefined');
    return undefined;
  }

  const fileConfig = mergeFileConfig(req?.config?.fileConfig);
  const fileTokenLimit = req?.body?.fileTokenLimit ?? fileConfig.fileTokenLimit;

  console.log('📄 [extractFileContext] Token limit:', fileTokenLimit);

  if (!fileTokenLimit) {
    // If no token limit, return undefined (no processing)
    console.log('📄 [extractFileContext] No token limit configured, returning undefined');
    return undefined;
  }

  let resultText = '';

  for (const file of attachments) {
    const source = file.source ?? FileSources.local;

    console.log('📄 [extractFileContext] Processing file:', {
      filename: file.filename,
      source,
      type: file.type,
      hasText: !!file.text,
      hasFilepath: !!file.filepath,
      filepathValue: file.filepath,
      filepathType: typeof file.filepath,
    });

    console.log('📄 [extractFileContext] Condition check:', {
      sourceMatch: source === FileSources.local,
      hasFilepath: !!file.filepath,
      filepathValue: file.filepath,
      willEnterBlock: source === FileSources.local && !!file.filepath,
    });

    if (source === FileSources.local && file.filepath) {
      try {
        console.log('📄 [extractFileContext] Reading local file from disk:', file.filename, 'type:', file.type);

        // Remove leading slash if present and join with process.cwd()
        const relativePath = file.filepath.startsWith('/')
          ? file.filepath.substring(1)
          : file.filepath;
        const absolutePath = path.join(process.cwd(), relativePath);

        console.log('📄 [extractFileContext] File path resolution:', {
          original: file.filepath,
          relativePath,
          cwd: process.cwd(),
          absolutePath,
        });

        // Try to read the file as text
        const textContent = await fs.readFile(absolutePath, 'utf-8');

        console.log('📄 [extractFileContext] ✅ Read file successfully, length:', textContent.length);
        const { text: limitedText, wasTruncated } = await processTextWithTokenLimit({
          text: textContent,
          tokenLimit: fileTokenLimit,
          tokenCountFn,
        });

        if (wasTruncated) {
          logger.debug(
            `[extractFileContext] Text content truncated for file: ${file.filename} due to token limits`,
          );
        }

        resultText += `${!resultText ? 'Attached document(s):\n```md' : '\n\n---\n\n'}# "${file.filename}"\n${limitedText}\n`;
        
        console.log('📄 [extractFileContext] ✅ Added file content to result, current length:', resultText.length);
      } catch (error) {
        logger.error(`[extractFileContext] ❌ Failed to read file: ${file.filename}`, error);
        console.error('📄 [extractFileContext] ❌ Error details:', error);
      }
    } else {
      console.log('📄 [extractFileContext] ⚠️ Skipping file (missing filepath):', {
        filename: file.filename,
        source,
        type: file.type,
        hasFilepath: !!file.filepath,
      });
    }
  }

  if (resultText) {
    resultText += '\n```';
    return resultText;
  }

  return undefined;
}
