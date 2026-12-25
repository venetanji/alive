//! Import the main plaintext patcher only. Do not extract or execute dependencies.
use std::collections::BTreeMap;

const INVALID: &str = "Unsupported or malformed Max device container.";

fn word(bytes: &[u8], offset: usize) -> Result<[u8; 4], &'static str> {
    bytes
        .get(offset..)
        .and_then(|s| s.first_chunk())
        .copied()
        .ok_or(INVALID)
}

fn size(bytes: &[u8], offset: usize) -> Result<usize, &'static str> {
    Ok(u32::from_be_bytes(word(bytes, offset)?) as usize)
}

// mx@c directories use big endian sizes including the eight-byte record header.
fn record<'a>(bytes: &mut &'a [u8]) -> Result<([u8; 4], &'a [u8]), &'static str> {
    let tag = word(bytes, 0)?;
    let len = size(bytes, 4)?;
    let value = bytes.get(8..len).ok_or(INVALID)?;
    *bytes = &bytes[len..];
    Ok((tag, value))
}

fn collective(bytes: &[u8]) -> Result<&[u8], &'static str> {
    if size(bytes, 4)? != 16 || size(bytes, 8)? != 0 {
        return Err(INVALID);
    }
    let offset = size(bytes, 12)?;
    let mut directory = bytes.get(offset..).ok_or(INVALID)?;
    let (list, mut entries) = record(&mut directory)?;
    let (entry, mut data) = record(&mut entries)?;
    if list != *b"dlst" || entry != *b"dire" {
        return Err(INVALID);
    }
    let mut fields = BTreeMap::new();
    while !data.is_empty() {
        let (tag, value) = record(&mut data)?;
        if fields.len() >= 32 || fields.insert(tag, value).is_some() {
            return Err(INVALID);
        }
    }
    let number = |tag: &[u8; 4]| {
        let value = fields.get(tag).filter(|v| v.len() == 4).ok_or(INVALID)?;
        size(value, 0)
    };
    if fields.get(b"type").copied() != Some(b"JSON".as_slice()) || number(b"of32")? != 16 {
        return Err(INVALID);
    }
    bytes
        .get(16..offset)
        .and_then(|data| data.get(..number(b"sz32").ok()?))
        .ok_or(INVALID)
}

// ampf chunk lengths are little endian and exclude the record header.
pub(super) fn source(bytes: &[u8]) -> Result<&[u8], &'static str> {
    if word(bytes, 0)? != *b"ampf"
        || word(bytes, 4)? != 4u32.to_le_bytes()
        || !matches!(
            &word(bytes, 8)?,
            b"aaaa" | b"iiii" | b"mmmm" | b"nagg" | b"natt"
        )
    {
        return Err(INVALID);
    }
    let mut chunk = &bytes[12..];
    if chunk.starts_with(b"meta") {
        let len = u32::from_le_bytes(word(chunk, 4)?) as usize;
        chunk = chunk[8..].get(len..).ok_or(INVALID)?;
    }
    if chunk.starts_with(b"ciph") {
        return Err("Protected Max devices cannot be imported.");
    }
    if !chunk.starts_with(b"ptch")
        || u32::from_le_bytes(word(chunk, 4)?) as usize != chunk.len() - 8
    {
        return Err(INVALID);
    }
    let mut data = &chunk[8..];
    if data.starts_with(b"mx@c") {
        data = collective(data)?;
    }
    if !data.starts_with(b"{") {
        return Err(INVALID);
    }
    Ok(data.strip_suffix(&[0]).unwrap_or(data))
}

#[cfg(test)]
mod tests {
    use super::*;
    fn chunk(tag: &[u8], data: &[u8]) -> Vec<u8> {
        [tag, &((8 + data.len()) as u32).to_be_bytes(), data].concat()
    }
    #[test]
    fn main_member_must_fit_before_the_directory() {
        let json = br#"{"patcher":{"boxes":[]}}"#;
        let mut archive = b"mx@c\0\0\0\x10\0\0\0\0".to_vec();
        archive.extend((16 + json.len() as u32).to_be_bytes());
        archive.extend(json);
        let fields = [
            chunk(b"type", b"JSON"),
            chunk(b"of32", &16u32.to_be_bytes()),
            chunk(b"sz32", &(json.len() as u32).to_be_bytes()),
        ]
        .concat();
        archive.extend(chunk(b"dlst", &chunk(b"dire", &fields)));
        assert_eq!(collective(&archive).unwrap(), json);
        for n in 0..archive.len() {
            assert!(collective(&archive[..n]).is_err());
        }
        *archive.last_mut().unwrap() += 1;
        assert!(collective(&archive).is_err());
    }
}
